"""initial domain schema

Revision ID: 0001
Revises: 
Create Date: 2026-12-21 15:11:41.947445
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = '0001'
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table('restaurants',
        sa.Column('id', sa.String(length=4), nullable=False),
        sa.Column('name', sa.Text(), nullable=False),
        sa.Column('city', sa.Text(), nullable=False),
        sa.Column('cuisine', sa.Text(), nullable=False),
        sa.Column('description', sa.Text(), nullable=False),
        sa.Column('lat', sa.Float(), nullable=False),
        sa.Column('lng', sa.Float(), nullable=False),
        sa.Column('rating', sa.Float(), nullable=False),
        sa.Column('open_hours', sa.Text(), nullable=False),
        sa.Column('is_open', sa.Boolean(), nullable=False),
        sa.Column('price_band', sa.Integer(), nullable=False),
        sa.CheckConstraint('lat BETWEEN -90 AND 90 AND lng BETWEEN -180 AND 180', name='ck_restaurant_coordinates'),
        sa.CheckConstraint('price_band BETWEEN 1 AND 4', name='ck_restaurant_price_band'),
        sa.CheckConstraint('rating BETWEEN 0 AND 5', name='ck_restaurant_rating'),
        sa.PrimaryKeyConstraint('id')
    )
    op.create_index('ix_restaurants_city', 'restaurants', ['city'], unique=False)
    op.create_table('users',
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('email', sa.Text(), nullable=True),
        sa.Column('password_hash', sa.Text(), nullable=True),
        sa.Column('name', sa.Text(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('email')
    )
    op.create_table('carts',
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('user_id', sa.Uuid(), nullable=False),
        sa.Column('restaurant_id', sa.String(length=4), nullable=True),
        sa.Column('version', sa.Integer(), server_default=sa.text('0'), nullable=False),
        sa.Column('active_constraints', postgresql.JSONB(astext_type=sa.Text()), server_default=sa.text("'{}'"), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.CheckConstraint('version >= 0', name='ck_cart_version'),
        sa.ForeignKeyConstraint(['restaurant_id'], ['restaurants.id'], ),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('id', 'user_id', name='uq_cart_id_user'),
        sa.UniqueConstraint('user_id')
    )
    op.create_table('conversations',
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('user_id', sa.Uuid(), nullable=False),
        sa.Column('state', postgresql.JSONB(astext_type=sa.Text()), server_default=sa.text("'{}'"), nullable=False),
        sa.Column('version', sa.Integer(), server_default=sa.text('0'), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.CheckConstraint('version >= 0', name='ck_conversation_version'),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ),
        sa.PrimaryKeyConstraint('id')
    )
    op.create_index('ix_conversations_user_id', 'conversations', ['user_id'], unique=False)
    op.create_table('dishes',
        sa.Column('id', sa.String(length=5), nullable=False),
        sa.Column('restaurant_id', sa.String(length=4), nullable=False),
        sa.Column('name', sa.Text(), nullable=False),
        sa.Column('veg_type', sa.String(length=6), nullable=False),
        sa.Column('jain_friendly', sa.Boolean(), nullable=False),
        sa.Column('spice_level', sa.Integer(), nullable=False),
        sa.Column('allergens', postgresql.ARRAY(sa.Text()), nullable=False),
        sa.Column('price_paise', sa.BigInteger(), nullable=False),
        sa.Column('prep_minutes', sa.Integer(), nullable=False),
        sa.Column('rating', sa.Float(), nullable=False),
        sa.CheckConstraint("NOT jain_friendly OR veg_type = 'veg'", name='ck_dish_jain'),
        sa.CheckConstraint("veg_type IN ('veg', 'egg', 'nonveg')", name='ck_dish_veg_type'),
        sa.CheckConstraint('prep_minutes > 0', name='ck_dish_prep'),
        sa.CheckConstraint('price_paise >= 0', name='ck_dish_price'),
        sa.CheckConstraint('rating BETWEEN 0 AND 5', name='ck_dish_rating'),
        sa.CheckConstraint('spice_level BETWEEN 0 AND 5', name='ck_dish_spice'),
        sa.ForeignKeyConstraint(['restaurant_id'], ['restaurants.id'], ),
        sa.PrimaryKeyConstraint('id')
    )
    op.create_index('ix_dishes_restaurant_id', 'dishes', ['restaurant_id'], unique=False)
    op.create_table('user_preferences',
        sa.Column('user_id', sa.Uuid(), nullable=False),
        sa.Column('learning_enabled', sa.Boolean(), server_default=sa.text('true'), nullable=False),
        sa.Column('learned_preferences', postgresql.JSONB(astext_type=sa.Text()), server_default=sa.text("'{}'"), nullable=False),
        sa.Column('orders_analyzed', sa.Integer(), server_default=sa.text('0'), nullable=False),
        sa.Column('reset_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.CheckConstraint('orders_analyzed >= 0', name='ck_preferences_orders'),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('user_id')
    )
    op.create_table('user_profiles',
        sa.Column('user_id', sa.Uuid(), nullable=False),
        sa.Column('city', sa.Text(), nullable=False),
        sa.Column('address', sa.Text(), nullable=True),
        sa.Column('lat', sa.Float(), nullable=True),
        sa.Column('lng', sa.Float(), nullable=True),
        sa.Column('diet', sa.String(length=12), nullable=False),
        sa.Column('allergens', postgresql.ARRAY(sa.Text()), server_default=sa.text("'{}'"), nullable=False),
        sa.Column('default_budget_paise', sa.BigInteger(), nullable=True),
        sa.Column('favorite_cuisines', postgresql.ARRAY(sa.Text()), server_default=sa.text("'{}'"), nullable=False),
        sa.Column('preferred_spice', sa.Integer(), nullable=True),
        sa.Column('version', sa.Integer(), server_default=sa.text('0'), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.CheckConstraint("diet IN ('veg', 'jain', 'eggetarian', 'nonveg')", name='ck_profile_diet'),
        sa.CheckConstraint('(lat IS NULL AND lng IS NULL) OR (lat IS NOT NULL AND lng IS NOT NULL AND lat BETWEEN -90 AND 90 AND lng BETWEEN -180 AND 180)', name='ck_profile_coordinates'),
        sa.CheckConstraint('default_budget_paise >= 0', name='ck_profile_budget'),
        sa.CheckConstraint('preferred_spice BETWEEN 0 AND 5', name='ck_profile_spice'),
        sa.CheckConstraint('version >= 0', name='ck_profile_version'),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('user_id')
    )
    op.create_table('cart_items',
        sa.Column('cart_id', sa.Uuid(), nullable=False),
        sa.Column('dish_id', sa.String(length=5), nullable=False),
        sa.Column('quantity', sa.Integer(), nullable=False),
        sa.CheckConstraint('quantity > 0', name='ck_cart_item_quantity'),
        sa.ForeignKeyConstraint(['cart_id'], ['carts.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['dish_id'], ['dishes.id'], ),
        sa.PrimaryKeyConstraint('cart_id', 'dish_id')
    )
    op.create_table('messages',
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('conversation_id', sa.Uuid(), nullable=False),
        sa.Column('role', sa.String(length=10), nullable=False),
        sa.Column('content', postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.CheckConstraint("role IN ('user', 'assistant', 'system', 'tool')", name='ck_message_role'),
        sa.ForeignKeyConstraint(['conversation_id'], ['conversations.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id')
    )
    op.create_index('ix_messages_conversation_created_at', 'messages', ['conversation_id', 'created_at'], unique=False)
    op.create_table('order_previews',
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('user_id', sa.Uuid(), nullable=False),
        sa.Column('cart_id', sa.Uuid(), nullable=False),
        sa.Column('cart_version', sa.Integer(), nullable=False),
        sa.Column('profile_version', sa.Integer(), nullable=False),
        sa.Column('digest', sa.Text(), nullable=False),
        sa.Column('snapshot', postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column('total_paise', sa.BigInteger(), nullable=False),
        sa.Column('approval_stage', sa.Integer(), server_default=sa.text('1'), nullable=False),
        sa.Column('expires_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('consumed_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('invalidated_at', sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint('approval_stage >= 1', name='ck_preview_stage'),
        sa.CheckConstraint('cart_version >= 0 AND profile_version >= 0', name='ck_preview_versions'),
        sa.CheckConstraint('consumed_at IS NULL OR invalidated_at IS NULL', name='ck_preview_terminal'),
        sa.CheckConstraint('total_paise >= 0', name='ck_preview_total'),
        sa.ForeignKeyConstraint(['cart_id', 'user_id'], ['carts.id', 'carts.user_id'], name='fk_preview_owned_cart'),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('id', 'user_id', name='uq_preview_id_user')
    )
    op.create_index('ix_order_previews_cart_id', 'order_previews', ['cart_id'], unique=False)
    op.create_index('ix_order_previews_user_id', 'order_previews', ['user_id'], unique=False)
    op.create_table('orders',
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('user_id', sa.Uuid(), nullable=False),
        sa.Column('restaurant_id', sa.String(length=4), nullable=False),
        sa.Column('confirmation_id', sa.Uuid(), nullable=False),
        sa.Column('total_paise', sa.BigInteger(), nullable=False),
        sa.Column('snapshot', postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column('status', sa.String(length=16), server_default=sa.text("'PLACED'"), nullable=False),
        sa.Column('placed_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('cancelled_at', sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("(status = 'CANCELLED') = (cancelled_at IS NOT NULL)", name='ck_order_cancellation'),
        sa.CheckConstraint("status IN ('PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED')", name='ck_order_status'),
        sa.CheckConstraint('total_paise >= 0', name='ck_order_total'),
        sa.ForeignKeyConstraint(['confirmation_id', 'user_id'], ['order_previews.id', 'order_previews.user_id'], name='fk_order_owned_preview'),
        sa.ForeignKeyConstraint(['restaurant_id'], ['restaurants.id'], ),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('confirmation_id')
    )
    op.create_index('ix_orders_user_placed_at', 'orders', ['user_id', 'placed_at'], unique=False)
    op.create_table('order_items',
        sa.Column('order_id', sa.Uuid(), nullable=False),
        sa.Column('dish_id', sa.String(length=5), nullable=False),
        sa.Column('name', sa.Text(), nullable=False),
        sa.Column('unit_price_paise', sa.BigInteger(), nullable=False),
        sa.Column('quantity', sa.Integer(), nullable=False),
        sa.Column('veg_type', sa.String(length=6), nullable=False),
        sa.Column('jain_friendly', sa.Boolean(), nullable=False),
        sa.Column('allergens', postgresql.ARRAY(sa.Text()), nullable=False),
        sa.Column('spice_level', sa.Integer(), nullable=False),
        sa.CheckConstraint("NOT jain_friendly OR veg_type = 'veg'", name='ck_order_item_jain'),
        sa.CheckConstraint("veg_type IN ('veg', 'egg', 'nonveg')", name='ck_order_item_veg_type'),
        sa.CheckConstraint('quantity > 0', name='ck_order_item_quantity'),
        sa.CheckConstraint('spice_level BETWEEN 0 AND 5', name='ck_order_item_spice'),
        sa.CheckConstraint('unit_price_paise >= 0', name='ck_order_item_price'),
        sa.ForeignKeyConstraint(['dish_id'], ['dishes.id'], ),
        sa.ForeignKeyConstraint(['order_id'], ['orders.id'], ),
        sa.PrimaryKeyConstraint('order_id', 'dish_id')
    )
    op.create_table('order_status_events',
        sa.Column('order_id', sa.Uuid(), nullable=False),
        sa.Column('status', sa.String(length=16), nullable=False),
        sa.Column('occurred_at', sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("status IN ('PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED')", name='ck_event_status'),
        sa.ForeignKeyConstraint(['order_id'], ['orders.id'], ),
        sa.PrimaryKeyConstraint('order_id', 'status')
    )


def downgrade() -> None:
    op.drop_table('order_status_events')
    op.drop_table('order_items')
    op.drop_index('ix_orders_user_placed_at', table_name='orders')
    op.drop_table('orders')
    op.drop_index('ix_order_previews_user_id', table_name='order_previews')
    op.drop_index('ix_order_previews_cart_id', table_name='order_previews')
    op.drop_table('order_previews')
    op.drop_index('ix_messages_conversation_created_at', table_name='messages')
    op.drop_table('messages')
    op.drop_table('cart_items')
    op.drop_table('user_profiles')
    op.drop_table('user_preferences')
    op.drop_index('ix_dishes_restaurant_id', table_name='dishes')
    op.drop_table('dishes')
    op.drop_index('ix_conversations_user_id', table_name='conversations')
    op.drop_table('conversations')
    op.drop_table('carts')
    op.drop_table('users')
    op.drop_index('ix_restaurants_city', table_name='restaurants')
    op.drop_table('restaurants')
