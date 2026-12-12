from collections.abc import AsyncIterator, Mapping, Sequence
from contextlib import asynccontextmanager
from functools import lru_cache
import os

from sqlalchemy import text
from sqlalchemy.engine import URL, make_url
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine


def database_url() -> URL:
    configured = os.getenv('NUTRIMATE_DATABASE_URL')
    if configured:
        url = make_url(configured)
        if url.drivername != 'mssql+aioodbc':
            raise ValueError('NUTRIMATE_DATABASE_URL must use mssql+aioodbc.')
        if os.getenv('NUTRIMATE_ENV') == 'production' and (
            url.query.get('Encrypt', '').lower() != 'yes'
            or url.query.get('TrustServerCertificate', '').lower() != 'no'
        ):
            raise ValueError('SQL Server must use validated TLS in production.')
        return url
    values = {key: os.getenv(f'MSSQL_{key}') for key in ('HOST', 'DATABASE', 'USER', 'PASSWORD')}
    if not all(values.values()):
        raise ValueError('Set NUTRIMATE_DATABASE_URL or MSSQL_HOST, MSSQL_DATABASE, MSSQL_USER and MSSQL_PASSWORD.')
    return URL.create(
        'mssql+aioodbc', username=values['USER'], password=values['PASSWORD'],
        host=values['HOST'], database=values['DATABASE'], port=int(os.getenv('MSSQL_PORT', '1433')),
        query={'driver': os.getenv('MSSQL_ODBC_DRIVER', 'ODBC Driver 18 for SQL Server'),
               'Encrypt': 'yes', 'TrustServerCertificate': (
                   'yes' if os.getenv('NUTRIMATE_ENV') != 'production' and os.getenv('MSSQL_TRUST_CERT') == '1' else 'no'
               )},
    )


@lru_cache(maxsize=1)
def engine():
    return create_async_engine(database_url(), pool_pre_ping=True, hide_parameters=True)


class Db:
    def __init__(self, session: AsyncSession):
        self.session = session

    async def fetch_one(self, sql: str, params: Mapping | None = None) -> dict | None:
        result = await self.session.execute(text(sql), params)
        row = result.mappings().first()
        return dict(row) if row is not None else None

    async def fetch_all(self, sql: str, params: Mapping | None = None) -> list[dict]:
        result = await self.session.execute(text(sql), params)
        return [dict(row) for row in result.mappings()]

    async def execute(self, sql: str, params: Mapping | Sequence[Mapping] | None = None) -> int:
        return (await self.session.execute(text(sql), params)).rowcount

    async def scalar(self, sql: str, params: Mapping | None = None):
        return (await self.session.execute(text(sql), params)).scalar()

    def atomic(self):
        return self.session.begin_nested() if self.session.in_transaction() else self.session.begin()


@asynccontextmanager
async def db_context() -> AsyncIterator[Db]:
    sessions = async_sessionmaker(engine(), expire_on_commit=False)
    async with sessions() as session:
        try:
            yield Db(session)
            await session.commit()
        except BaseException:
            await session.rollback()
            raise


async def get_db() -> AsyncIterator[Db]:
    async with db_context() as db:
        yield db
