import { Global, Module } from '@nestjs/common';
import { RegistrationCodesService } from './registration-codes.service';
import { SettingsService } from './settings.service';

/** Platform settings and registration codes, for joining (API and worker) and the Master Workplace. */
@Global()
@Module({
  providers: [SettingsService, RegistrationCodesService],
  exports: [SettingsService, RegistrationCodesService],
})
export class PlatformModule {}
