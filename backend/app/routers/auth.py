import uuid
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from app.db import get_db
from app.models.user import User
from app.schemas.user import UserCreate, UserOut
from app.schemas.auth import LoginRequest, TokenResponse, RefreshRequest
from app.auth.security import hash_password, verify_password
from app.auth.jwt_handler import create_access_token, create_refresh_token, decode_token
from app.auth.dependencies import get_current_user
from app.auth.rate_limit import LOGIN_LIMIT, SIGNUP_LIMIT, RateLimit

router = APIRouter(prefix="/auth", tags=["auth"])


signup_rate_limit = RateLimit(SIGNUP_LIMIT)
login_rate_limit = RateLimit(LOGIN_LIMIT)


@router.post("/signup", response_model=UserOut, status_code=status.HTTP_201_CREATED,
             dependencies=[Depends(signup_rate_limit)])
def signup(payload: UserCreate, db: Session = Depends(get_db)):
    if len(payload.password) < 8 or len(payload.password.encode("utf-8")) > 72:
        raise HTTPException(status_code=422, detail="Password must be 8–72 bytes")
    email = payload.email.lower()
    existing = db.query(User).filter(User.email == email).first()
    if existing:
        raise HTTPException(status_code=400, detail="Email already registered")

    user = User(
        email=email,
        name=payload.name,
        hashed_password=hash_password(payload.password),
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


@router.post("/login", response_model=TokenResponse, dependencies=[Depends(login_rate_limit)])
def login(payload: LoginRequest, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.email == payload.email.lower()).first()
    if user is None or not verify_password(payload.password, user.hashed_password):
        raise HTTPException(status_code=401, detail="Incorrect email or password")

    return TokenResponse(
        access_token=create_access_token(user.id, user.session_version),
        refresh_token=create_refresh_token(user.id, user.session_version),
    )


@router.post("/refresh", response_model=TokenResponse)
def refresh(payload: RefreshRequest, db: Session = Depends(get_db)):
    try:
        data = decode_token(payload.refresh_token)
    except ValueError:
        raise HTTPException(status_code=401, detail="Invalid or expired refresh token")

    if data.get("type") != "refresh":
        raise HTTPException(status_code=401, detail="Invalid token type")

    user_id = uuid.UUID(data["sub"])
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=401, detail="User not found")
    if data.get("sv", 0) != user.session_version:
        raise HTTPException(status_code=401, detail="Session expired")

    return TokenResponse(
        access_token=create_access_token(user.id, user.session_version),
        refresh_token=create_refresh_token(user.id, user.session_version),
    )


@router.get("/me", response_model=UserOut)
def me(current_user: User = Depends(get_current_user)):
    return current_user
