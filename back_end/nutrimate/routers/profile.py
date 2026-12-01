from fastapi import APIRouter, Depends
from sqlalchemy import update
from sqlalchemy.exc import IntegrityError

from ..db import Profile
from ..dependencies import current, database
from ..schemas import ProfileData

router = APIRouter(tags=["A2"])


@router.get("/profile", response_model=ProfileData)
def get_profile(session=Depends(current), db=Depends(database)):
    """Return the signed-in user's profile, or empty defaults before the first save."""
    profile = db.get(Profile, session.user_id)
    return profile if profile is not None else ProfileData()


@router.put("/profile", response_model=ProfileData)
def put_profile(data: ProfileData, session=Depends(current), db=Depends(database)):
    """Create or replace the signed-in user's profile. Omitted fields are cleared."""
    user_id = session.user_id
    values = data.model_dump()
    replace = update(Profile).where(Profile.user_id == user_id).values(**values)
    if db.execute(replace).rowcount == 0:
        db.add(Profile(user_id=user_id, **values))
        try:
            db.flush()
        except IntegrityError:
            db.rollback()
            # A concurrent first save may have inserted the row in the meantime.
            if db.execute(replace).rowcount == 0:
                raise
    db.commit()
    return data
