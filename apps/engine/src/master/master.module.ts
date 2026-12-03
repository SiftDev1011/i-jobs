import { Module } from '@nestjs/common';
import { AnalyticsService } from './analytics.service';
import { DirectoryService } from './directory.service';
import { MasterController } from './master.controller';
import { StaffService } from './staff.service';

/** The Master Workplace: staff and their permissions, settings, registration codes, analytics and lists. */
@Module({
  controllers: [MasterController],
  providers: [StaffService, AnalyticsService, DirectoryService],
})
export class MasterModule {}
