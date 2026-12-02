import { Module } from '@nestjs/common';
import { BusinessUsersController } from './users.controller';
import { BusinessUsersService } from './users.service';

@Module({
  controllers: [BusinessUsersController],
  providers: [BusinessUsersService],
})
export class BusinessUsersModule {}
