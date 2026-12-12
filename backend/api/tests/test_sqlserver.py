import os

import pytest

from api.db import db_context, engine


@pytest.mark.skipif(os.getenv('NUTRIMATE_SQLSERVER_TEST') != '1', reason='Requires an isolated, migrated SQL Server database')
@pytest.mark.asyncio
async def test_sqlserver_schema_and_transaction():
    try:
        async with db_context() as db:
            for table in ('users', 'foods', 'WeeklyPlans', 'workout_runs', 'profile_health', 'strava_activity_cache'):
                assert await db.scalar('SELECT OBJECT_ID(:table)', {'table': f'dbo.{table}'}) is not None
            await db.execute('CREATE TABLE #nutrimate_test (id INT NOT NULL PRIMARY KEY, value NVARCHAR(40) NOT NULL)')
            await db.execute('INSERT INTO #nutrimate_test (id, value) VALUES (1,:text)', {'text': 'Dinh dưỡng'})
            assert await db.scalar('SELECT value FROM #nutrimate_test WHERE id=1') == 'Dinh dưỡng'
            await db.execute('DROP TABLE #nutrimate_test')
    finally:
        await engine().dispose()
