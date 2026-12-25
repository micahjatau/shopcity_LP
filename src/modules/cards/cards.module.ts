import { Module } from '@nestjs/common';
import { PrismaModule } from '../../database/prisma.module';
import { ActiveBalanceModule } from '../../common/balance/active-balance.module';
import { AuditModule } from '../audit/audit.module';
import { NotificationDomainModule } from '../../common/notifications/notification-domain.module';
import { CardsController } from './cards.controller';
import { CardsService } from './cards.service';

@Module({
  imports: [
    PrismaModule,
    AuditModule,
    ActiveBalanceModule,
    NotificationDomainModule,
  ],
  controllers: [CardsController],
  providers: [CardsService],
  exports: [CardsService],
})
export class CardsModule {}
