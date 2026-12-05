import { Global, Module } from '@nestjs/common';
import { FreeAccessService } from '../communities/free-access.service';
import { RegistrationCodesService } from './registration-codes.service';
import { SettingsService } from './settings.service';

/** Platform settings, registration codes and free access: used when joining (API and worker) and by the Master Workplace. */
@Global()
@Module({
  providers: [SettingsService, RegistrationCodesService, FreeAccessService],
  exports: [SettingsService, RegistrationCodesService, FreeAccessService],
})
export class PlatformModule {}
