"""Create a local demo project from the owner's sample dataset."""

import argparse
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from app.auth.security import hash_password
from app.config import settings
from app.db import SessionLocal
from app.models import MemberStatus, Project, ProjectMember, ProjectRole, User
from app.services.dataset_storage import stage_dataset
from app.services.ingestion import IngestionError, prepare_dataset


DEMO_EMAIL = "ner-demo@example.com"
DEMO_PASSWORD = "nukener-demo-password"
DEMO_PROJECT = "NER Review Demo"
DEFAULT_SAMPLE = Path(__file__).resolve().parents[2] / "data" / "sample.json"


def main() -> None:
    if settings.ENVIRONMENT.strip().lower() == "production":
        raise SystemExit("Demo seed is disabled in production.")

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dataset", type=Path, nargs="?", default=DEFAULT_SAMPLE)
    args = parser.parse_args()
    try:
        with args.dataset.open("rb") as sample:
            raw = sample.read(settings.MAX_UPLOAD_BYTES + 1)
        if len(raw) > settings.MAX_UPLOAD_BYTES:
            raise SystemExit("Dataset exceeds the configured upload size limit.")
        chunks, entities_without_offsets = prepare_dataset(raw, args.dataset.name)
    except FileNotFoundError as exc:
        raise SystemExit(f"Dataset not found at {args.dataset}. Place the supplied sample at data/sample.json.") from exc
    except (OSError, IngestionError) as exc:
        raise SystemExit(f"Could not load {args.dataset}: {exc}") from exc

    with SessionLocal.begin() as db:
        db.execute(
            insert(User)
            .values(email=DEMO_EMAIL, name="NER Demo", hashed_password=hash_password(DEMO_PASSWORD))
            .on_conflict_do_nothing(index_elements=[User.email])
        )
        # Lock the demo user while checking and creating its project to serialize seed runs.
        user_id = db.execute(select(User.id).where(User.email == DEMO_EMAIL).with_for_update()).scalar_one()
        project_id = db.scalar(select(Project.id).where(
            Project.owner_id == user_id, Project.name == DEMO_PROJECT,
        ))
        if project_id is not None:
            print(f"Demo project already exists for {DEMO_EMAIL}.")
            return

        project = Project(name=DEMO_PROJECT, owner_id=user_id)
        db.add(project)
        db.flush()
        db.add(ProjectMember(
            project_id=project.id, user_id=user_id, role=ProjectRole.OWNER,
            status=MemberStatus.ACCEPTED, invited_by=user_id,
        ))
        summary = stage_dataset(db, project.id, chunks, entities_without_offsets)

    print(f"Seeded {summary.documents_created} documents and {summary.entities_created} entities for {DEMO_EMAIL}.")


if __name__ == "__main__":
    main()
