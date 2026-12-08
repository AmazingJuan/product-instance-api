import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Role } from '../common/constants/roles';
import { AuthenticatedUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { ListInstancesQueryDto } from './dto/list-instances-query.dto';
import { RegisterInstanceDto } from './dto/register-instance.dto';
import { ProductInstance } from './entities/product-instance.entity';
import { InstancesService, PaginatedInstances } from './instances.service';

@ApiTags('Instances')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('instances')
export class InstancesController {
  constructor(private readonly instancesService: InstancesService) {}

  @Post()
  @Roles(Role.CUSTOMER, Role.ADMIN)
  @ApiOperation({ summary: 'Register a new product instance' })
  @ApiResponse({ status: 201, description: 'Product instance registered' })
  @ApiResponse({ status: 400, description: 'Invalid input' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 409, description: 'Duplicate active instance or instance limit reached' })
  register(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: RegisterInstanceDto,
  ): Promise<ProductInstance> {
    return this.instancesService.register(user.id, dto);
  }

  @Get()
  @Roles(Role.CUSTOMER, Role.ADMIN)
  @ApiOperation({
    summary: 'List product instances (customers see their own; admins can list all or filter by ownerId)',
  })
  @ApiResponse({ status: 200, description: 'Paginated product instances' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 403, description: 'Customers cannot filter by another ownerId' })
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListInstancesQueryDto,
  ): Promise<PaginatedInstances> {
    return this.instancesService.list(user, query);
  }

  @Get(':id')
  @Roles(Role.CUSTOMER, Role.ADMIN)
  @ApiOperation({ summary: 'Get a single product instance (owner or admin)' })
  @ApiResponse({ status: 200, description: 'Product instance details' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 403, description: 'Instance belongs to another user' })
  @ApiResponse({ status: 404, description: 'Instance not found' })
  getOne(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<ProductInstance> {
    return this.instancesService.findByIdForActor(user, id);
  }

  @Post(':id/deactivate')
  @Roles(Role.ADMIN)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Deactivate an active product instance (admin only)' })
  @ApiResponse({ status: 200, description: 'Product instance deactivated' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 403, description: 'Admin role required' })
  @ApiResponse({ status: 404, description: 'Instance not found' })
  @ApiResponse({ status: 409, description: 'Instance is already deactivated' })
  deactivate(@Param('id', new ParseUUIDPipe()) id: string): Promise<ProductInstance> {
    return this.instancesService.deactivate(id);
  }
}
