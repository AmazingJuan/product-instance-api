import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  registerDecorator,
  ValidationOptions,
} from 'class-validator';

const MAX_METADATA_BYTES = 4096;

function IsPlainMetadataObject(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: 'isPlainMetadataObject',
      target: object.constructor,
      propertyName,
      options: {
        message: `metadata must be a JSON object of at most ${MAX_METADATA_BYTES} bytes`,
        ...validationOptions,
      },
      validator: {
        validate(value: unknown): boolean {
          if (value === null || typeof value !== 'object' || Array.isArray(value)) {
            return false;
          }
          try {
            return Buffer.byteLength(JSON.stringify(value), 'utf8') <= MAX_METADATA_BYTES;
          } catch {
            return false;
          }
        },
      },
    });
  };
}

export class RegisterInstanceDto {
  @ApiProperty({ example: 'skyblock-core', description: 'Product identifier' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MinLength(2)
  @MaxLength(100)
  @Matches(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/, {
    message: 'productId may only contain letters, numbers, dots, underscores, and hyphens',
  })
  productId: string;

  @ApiProperty({
    example: 'srv-eu-west-01',
    description: 'Unique instance key/fingerprint for this product',
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MinLength(1)
  @MaxLength(128)
  @Matches(/^[a-zA-Z0-9][a-zA-Z0-9._:-]*$/, {
    message: 'instanceKey may only contain letters, numbers, dots, underscores, colons, and hyphens',
  })
  instanceKey: string;

  @ApiPropertyOptional({ example: 'EU Production Node 1', maxLength: 120 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional({
    example: { region: 'eu-west-1', version: '2.4.0' },
    description: 'Optional key-value metadata (max 4 KB)',
  })
  @IsOptional()
  @IsPlainMetadataObject()
  metadata?: Record<string, unknown>;
}
