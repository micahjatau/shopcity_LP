import { Module } from '@nestjs/common';
import { NotificationDomainModule } from '../../common/notifications/notification-domain.module';

@Module({
  imports: [NotificationDomainModule],
  exports: [NotificationDomainModule],
})
export class NotificationsModule {}
