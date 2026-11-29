import { Controller, Get, GoneException } from '@nestjs/common';
import { ApiExcludeEndpoint } from '@nestjs/swagger';
import { PublicRoute } from '../../common/auth/public-route.decorator';

@Controller({ path: 'cron/report-materialization', version: '1' })
export class ReportMaterializationCronController {
  @PublicRoute()
  @Get()
  @ApiExcludeEndpoint()
  run(): never {
    throw new GoneException(
      'This legacy schedule is retired; use the authenticated Supabase scheduler.',
    );
  }
}
