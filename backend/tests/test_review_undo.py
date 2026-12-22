import json
import unittest

from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.db import Base
from app.models.document import Chunk, Document, Entity
from app.models.project import Project, ProjectMember, ProjectRole
from app.models.user import User
from app.models.version import ProjectVersion
from app.routers.documents import get_document, list_documents
from app.routers.exports import export_reviews
from app.routers.reviews import list_entity_reviews, submit_review
from app.schemas.review import ReviewCreate
from app.services.locking import acquire_lock
from app.services.metrics import get_document_metrics
from app.services.versioning import _serialize_project, compare_snapshots, revert_to_version


class ReviewUndoTests(unittest.IsolatedAsyncioTestCase):
    async def test_undo_clears_grouped_mentions_and_preserves_review_history(self):
        engine = create_engine("sqlite://")
        self.addCleanup(engine.dispose)
        Base.metadata.create_all(engine, tables=[
            table for table in Base.metadata.sorted_tables if table is not ProjectVersion.__table__
        ])

        with Session(engine) as db:
            user = User(name="Reviewer", email="reviewer@example.com", hashed_password="unused")
            project = Project(name="Reviews", owner=user)
            membership = ProjectMember(project=project, user=user, role=ProjectRole.OWNER)
            document = Document(project=project, doc_id_external="d1")
            chunk = Chunk(document=document, chunk_id_external="c1", text="SPARC and Sparc")
            first = Entity(chunk=chunk, text="SPARC", label="Fusion Device", normalized_text="SPARC")
            second = Entity(chunk=chunk, text="Sparc", label="Fusion Device", normalized_text="sparc")
            empty_document = Document(project=project, doc_id_external="empty")
            db.add_all([membership, first, second, empty_document])
            db.commit()
            project_id, document_id, first_id, second_id = project.id, document.id, first.id, second.id
            acquire_lock(db, document, user)

            await submit_review(project_id, first_id, ReviewCreate(verdict="TP"), membership, db)
            reviewed = _serialize_project(db, project_id)
            self.assertEqual(get_document_metrics(db, document_id).tp, 1)
            summaries = {d.doc_id_external: d for d in list_documents(project_id, membership, db)}
            self.assertEqual((summaries["d1"].total_model_entities, summaries["d1"].reviewed_model_entities), (1, 1))
            self.assertEqual((summaries["empty"].total_model_entities, summaries["empty"].reviewed_model_entities), (0, 0))

            undo = await submit_review(project_id, second_id, ReviewCreate(verdict=None), membership, db)
            self.assertIsNone(undo.verdict)
            detail = get_document(project_id, "d1", membership, db)
            self.assertTrue(all(entity.current_review is None for entity in detail.chunks[0].entities))
            self.assertEqual(get_document_metrics(db, document_id).reviewed_model_entities, 0)
            summary = next(d for d in list_documents(project_id, membership, db) if d.id == document_id)
            self.assertEqual(summary.reviewed_model_entities, 0)
            exported = json.loads(export_reviews(project_id, "json", membership, db).body)
            self.assertTrue(all(row["verdict"] is None for row in exported))

            cleared = _serialize_project(db, project_id)
            changes = compare_snapshots(reviewed, cleared)["changes"]
            self.assertEqual([(c["before"], c["after"]) for c in changes], [("TP", None)] * 2)
            await submit_review(project_id, first_id, ReviewCreate(verdict="FP"), membership, db)
            self.assertEqual(get_document_metrics(db, document_id).fp, 1)

            revert_to_version(db, project_id, ProjectVersion(snapshot=cleared))
            for entity_id in (first_id, second_id):
                history = list_entity_reviews(project_id, entity_id, membership, db)
                self.assertEqual([review.verdict for review in history], [None, "TP"])
            self.assertEqual(get_document_metrics(db, document_id).reviewed_model_entities, 0)
