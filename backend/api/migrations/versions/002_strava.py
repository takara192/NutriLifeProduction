from pathlib import Path

from alembic import op


revision = '002_strava'
down_revision = '001_initial'
branch_labels = None
depends_on = None


def upgrade():
    source = Path(__file__).resolve().parents[1] / '002_strava.sql'
    for statement in source.read_text(encoding='utf-8').strip().split(';\n\n'):
        op.execute(statement.strip().removesuffix(';'))


def downgrade():
    raise RuntimeError('Restore a backup to roll back the Strava integration.')
