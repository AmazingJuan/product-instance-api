import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * - Records who deactivated an instance (customers may now deactivate their own instances,
 *   admins can deactivate any), which also powers the self-deactivation slot cooldown.
 * - Adds an index for the admin "list all instances" query, which orders by created_at without
 *   an owner filter and previously required a sequential scan + sort.
 */
export class InstanceDeactivationAudit1740000000001 implements MigrationInterface {
  name = 'InstanceDeactivationAudit1740000000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "product_instances"
        ADD COLUMN "deactivated_by_id" uuid,
        ADD CONSTRAINT "fk_product_instances_deactivated_by"
          FOREIGN KEY ("deactivated_by_id") REFERENCES "users"("id") ON DELETE SET NULL
    `);

    await queryRunner.query(`
      CREATE INDEX "idx_product_instances_owner_deactivated_at"
      ON "product_instances" ("owner_id", "deactivated_at")
      WHERE "status" = 'DEACTIVATED'
    `);

    await queryRunner.query(`
      CREATE INDEX "idx_product_instances_created_at"
      ON "product_instances" ("created_at" DESC, "id" DESC)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_product_instances_created_at"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_product_instances_owner_deactivated_at"`);
    await queryRunner.query(`
      ALTER TABLE "product_instances"
        DROP CONSTRAINT IF EXISTS "fk_product_instances_deactivated_by",
        DROP COLUMN IF EXISTS "deactivated_by_id"
    `);
  }
}
