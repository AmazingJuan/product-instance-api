import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsString,
  MaxLength,
  MinLength,
  registerDecorator,
  ValidationOptions,
} from 'class-validator';
import { BCRYPT_MAX_PASSWORD_BYTES } from '../password.service';

function MaxUtf8Bytes(maxBytes: number, validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: 'maxUtf8Bytes',
      target: object.constructor,
      propertyName,
      options: {
        message: `${propertyName} must be at most ${maxBytes} bytes when UTF-8 encoded`,
        ...validationOptions,
      },
      validator: {
        validate: (value: unknown) =>
          typeof value === 'string' && Buffer.byteLength(value, 'utf8') <= maxBytes,
      },
    });
  };
}

export class RegisterDto {
  @ApiProperty({ example: 'alice@example.com' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail()
  @MaxLength(255)
  email: string;

  @ApiProperty({
    example: 'StrongPass123!',
    minLength: 8,
    maxLength: BCRYPT_MAX_PASSWORD_BYTES,
    description: `8 characters minimum, ${BCRYPT_MAX_PASSWORD_BYTES} bytes maximum (bcrypt limit)`,
  })
  @IsString()
  @MinLength(8)
  @MaxUtf8Bytes(BCRYPT_MAX_PASSWORD_BYTES)
  password: string;
}
