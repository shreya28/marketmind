"""state and district study areas with real boundaries

Revision ID: 0003
Revises: 0002
"""
from alembic import op
import sqlalchemy as sa
import geoalchemy2


revision = '0003'
down_revision = '0002'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column('regions', sa.Column('kind', sa.String(length=16), nullable=False, server_default='district'))
    op.add_column('regions', sa.Column('parent_id', sa.Integer(), nullable=True))
    op.add_column('regions', sa.Column('osm_relation_id', sa.Integer(), nullable=True))
    op.add_column('regions', sa.Column(
        'boundary', geoalchemy2.types.Geometry(geometry_type='MULTIPOLYGON', srid=4326, spatial_index=False),
        nullable=True))
    op.create_foreign_key(op.f('fk_regions_parent_id_regions'), 'regions', 'regions', ['parent_id'], ['id'],
                          ondelete='SET NULL')
    op.create_index(op.f('ix_regions_parent_id'), 'regions', ['parent_id'])
    op.create_index('ix_regions_boundary', 'regions', ['boundary'], postgresql_using='gist')
    op.create_check_constraint('kind_valid', 'regions', "kind in ('state','district')")
    # A district is itself; a state is itself plus its districts. Every region filter goes through this.
    op.execute("""
        CREATE FUNCTION region_scope(rid integer) RETURNS integer[] LANGUAGE sql STABLE PARALLEL SAFE AS
        $$ SELECT array_agg(id) FROM regions WHERE id = rid OR parent_id = rid $$
    """)


def downgrade() -> None:
    op.execute("DROP FUNCTION region_scope(integer)")
    op.drop_constraint('kind_valid', 'regions', type_='check')
    op.drop_index('ix_regions_boundary', table_name='regions', postgresql_using='gist')
    op.drop_index(op.f('ix_regions_parent_id'), table_name='regions')
    op.drop_constraint(op.f('fk_regions_parent_id_regions'), 'regions', type_='foreignkey')
    for c in ('boundary', 'osm_relation_id', 'parent_id', 'kind'):
        op.drop_column('regions', c)
