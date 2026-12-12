from pathlib import Path

from alembic import op


revision = '003_health_profiles'
down_revision = '002_strava'
branch_labels = None
depends_on = None


def upgrade():
    sql = Path(__file__).resolve().parents[1] / '003_health_profiles.sql'
    for statement in sql.read_text(encoding='utf-8').strip().split(';\n\n'):
        op.execute(statement.strip().removesuffix(';'))


def downgrade():
    raise RuntimeError('Restore a backup to roll back the health profile migration.')
