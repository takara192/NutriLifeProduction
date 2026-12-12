import argparse
import asyncio
import os
from pathlib import Path

from alembic import command
from alembic.config import Config
from dotenv import load_dotenv
from sqlalchemy.ext.asyncio import create_async_engine

from .db import database_url


async def create_local_database():
    url = database_url()
    if (os.getenv('NUTRIMATE_ENV') != 'development' or url.host not in ('127.0.0.1', 'localhost', '::1')
            or url.database is None or url.database.lower() in ('master', 'model', 'msdb', 'tempdb')):
        raise ValueError('--create-local requires a loopback SQL Server and NUTRIMATE_ENV=development.')
    server = create_async_engine(url.set(database='master'), isolation_level='AUTOCOMMIT', hide_parameters=True)
    database = '[' + url.database.replace(']', ']]') + ']'
    try:
        async with server.connect() as connection:
            if (await connection.exec_driver_sql('SELECT DB_ID(?)', (url.database,))).scalar_one() is None:
                await connection.exec_driver_sql(f'CREATE DATABASE {database}')
    finally:
        await server.dispose()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--env-file', type=Path)
    parser.add_argument('--sql', action='store_true', help='Emit SQL without connecting to the database.')
    parser.add_argument('--create-local', action='store_true', help='Create the configured local development database if absent.')
    options = parser.parse_args()
    if options.env_file:
        load_dotenv(options.env_file)
    if options.create_local:
        if options.sql:
            parser.error('--sql and --create-local are mutually exclusive.')
        asyncio.run(create_local_database())
    config = Config()
    config.set_main_option('script_location', str(Path(__file__).with_name('migrations')))
    command.upgrade(config, 'head', sql=options.sql)


if __name__ == '__main__':
    main()
