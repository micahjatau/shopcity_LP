import { GoneException } from '@nestjs/common';
import { ReportMaterializationCronController } from './report-materialization-cron.controller';

describe('ReportMaterializationCronController (deprecated legacy route)', () => {
  it('always returns Gone and has no materializer or database dependency', () => {
    const controller = new ReportMaterializationCronController();

    expect(() => controller.run()).toThrow(GoneException);
    expect(controller).toEqual({});
  });
});
