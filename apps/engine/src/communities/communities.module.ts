import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module';
import { JobsModule } from '../jobs/jobs.module';
import { PagaClient } from '../money/paga';
import { PayoutsService } from '../money/payouts.service';
import { AdminCommunitiesService } from './admin-communities.service';
import { CommunitiesController } from './communities.controller';
import { DemoPaymentsController } from './demo-payments.controller';
import { MembershipService } from './membership.service';
import { OwnerService } from './owner.service';
import { SpaceService } from './space.service';
import { SpacesController } from './spaces.controller';
import { StudioService } from './studio.service';

/** Communities, their spaces and the Owner Studio, owners, memberships, Selar codes, Paga payments, the ledger and payouts. */
@Module({
  imports: [AiModule, JobsModule],
  controllers: [CommunitiesController, DemoPaymentsController, SpacesController],
  providers: [OwnerService, MembershipService, AdminCommunitiesService, PayoutsService, PagaClient, SpaceService, StudioService],
  exports: [OwnerService, MembershipService, PayoutsService, PagaClient],
})
export class CommunitiesModule {}
