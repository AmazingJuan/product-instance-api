import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import { InstanceStatus } from '../entities/product-instance.entity';

export class ListInstancesQueryDto {
  @ApiPropertyOptional({ enum: InstanceStatus })
  @IsOptional()
  @IsEnum(InstanceStatus)
  status?: InstanceStatus;

  @ApiPropertyOptional({ example: 'skyblock-core' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsString()
  @MaxLength(100)
  productId?: string;

  @ApiPropertyOptional({
    description: 'Filter by owner user ID (admin only; customers are always scoped to themselves)',
  })
  @IsOptional()
  @IsUUID()
  ownerId?: string;

  @ApiPropertyOptional({ default: 50, minimum: 1, maximum: 100 })
  @Transform(({ value }) => (value !== undefined ? Number(value) : 50))
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 50;

  @ApiPropertyOptional({ default: 0, minimum: 0, maximum: 100000 })
  @Transform(({ value }) => (value !== undefined ? Number(value) : 0))
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100_000)
  offset = 0;
}
