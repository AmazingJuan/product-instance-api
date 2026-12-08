import { Body, Controller, Param, ParseUUIDPipe, Patch, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Role } from '../common/constants/roles';
import { Roles } from '../common/decorators/roles.decorator';
import { UpdateInstanceLimitDto } from './dto/update-instance-limit.dto';
import { UserLimitResponse, UsersService } from './users.service';

@ApiTags('Users (Admin)')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Patch(':id/limit')
  @ApiOperation({ summary: 'Configure a per-user instance limit override (admin only)' })
  @ApiResponse({ status: 200, description: 'User instance limit updated' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 403, description: 'Admin role required' })
  @ApiResponse({ status: 404, description: 'User not found' })
  updateLimit(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateInstanceLimitDto,
  ): Promise<UserLimitResponse> {
    return this.usersService.updateInstanceLimit(id, dto.instanceLimit);
  }
}
