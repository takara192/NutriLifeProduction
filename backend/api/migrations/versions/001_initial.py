from pathlib import Path

from alembic import op


revision = '001_initial'
down_revision = None
branch_labels = None
depends_on = None


def upgrade():
    source = Path(__file__).resolve().parents[1] / '001_initial.sql'
    for statement in source.read_text(encoding='utf-8').strip().split(';\n\n'):
        op.execute(statement.strip().removesuffix(';'))


def downgrade():
    raise RuntimeError('The baseline contains user data. Restore a backup to roll back the baseline.')
