import { MigrationInterface, QueryRunner } from 'typeorm';

export class InitialSchema1740000000000 implements MigrationInterface {
  name = 'InitialSchema1740000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TYPE "user_role_enum" AS ENUM ('CUSTOMER', 'ADMIN')
    `);

    await queryRunner.query(`
      CREATE TYPE "product_instance_status_enum" AS ENUM ('ACTIVE', 'DEACTIVATED')
    `);

    await queryRunner.query(`
      CREATE TABLE "users" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "email" varchar(255) NOT NULL,
        "password_hash" varchar(255) NOT NULL,
        "role" "user_role_enum" NOT NULL DEFAULT 'CUSTOMER',
        "instance_limit" integer,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_users" PRIMARY KEY ("id"),
        CONSTRAINT "uq_users_email" UNIQUE ("email"),
        CONSTRAINT "chk_users_instance_limit_positive"
          CHECK ("instance_limit" IS NULL OR "instance_limit" >= 1)
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "product_instances" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "owner_id" uuid NOT NULL,
        "product_id" varchar(100) NOT NULL,
        "instance_key" varchar(128) NOT NULL,
        "name" varchar(120),
        "metadata" jsonb,
        "status" "product_instance_status_enum" NOT NULL DEFAULT 'ACTIVE',
        "activated_at" timestamptz NOT NULL DEFAULT now(),
        "deactivated_at" timestamptz,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_product_instances" PRIMARY KEY ("id"),
        CONSTRAINT "fk_product_instances_owner"
          FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE CASCADE,
        CONSTRAINT "chk_product_instances_status_deactivated_at"
          CHECK (
            ("status" = 'ACTIVE' AND "deactivated_at" IS NULL)
            OR ("status" = 'DEACTIVATED' AND "deactivated_at" IS NOT NULL)
          ),
        CONSTRAINT "chk_product_instances_product_id_non_empty"
          CHECK (length(btrim("product_id")) > 0),
        CONSTRAINT "chk_product_instances_instance_key_non_empty"
          CHECK (length(btrim("instance_key")) > 0)
      )
    `);

    await queryRunner.query(`
      CREATE INDEX "idx_product_instances_owner_status"
      ON "product_instances" ("owner_id", "status", "created_at" DESC)
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX "uq_product_instances_active_key"
      ON "product_instances" ("owner_id", "product_id", "instance_key")
      WHERE "status" = 'ACTIVE'
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "uq_product_instances_active_key"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_product_instances_owner_status"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "product_instances"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "users"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "product_instance_status_enum"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "user_role_enum"`);
  }
}
