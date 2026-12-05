import { Module } from '@nestjs/common';
import { AdminJobsController } from './admin.controller';
import { JobsController } from './jobs.controller';
import { JobsService } from './jobs.service';
import { StaffJobsController } from './staff-jobs.controller';
import { StaffJobsService } from './staff-jobs.service';

@Module({
  controllers: [JobsController, AdminJobsController, StaffJobsController],
  providers: [JobsService, StaffJobsService],
  exports: [JobsService],
})
export class JobsModule {}
