import { ApiProperty } from '@nestjs/swagger';
import { IsInt, Min, ValidateIf } from 'class-validator';

export class UpdateInstanceLimitDto {
  @ApiProperty({
    example: 5,
    nullable: true,
    description: 'Positive integer limit override, or null to use the global default',
  })
  @ValidateIf((_obj, value) => value !== null)
  @IsInt()
  @Min(1)
  instanceLimit: number | null;
}
