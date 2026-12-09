import {
  Controller,
  Inject,
  MessageEvent,
  Post,
  Query,
  Req,
  Sse,
  UnauthorizedException,
} from '@nestjs/common';
import {Observable} from 'rxjs';
import {Public} from '../../common/auth.decorators';
import {EventsService} from '../../infra/events.service';
import {workspaceKeys} from '../../infra/workspace-revisions';
import {AuthService} from '../auth/auth.service';

@Controller('events')
export class EventsController {
  constructor(
    @Inject(EventsService) private readonly events: EventsService,
    @Inject(AuthService) private readonly auth: AuthService,
  ) {}

  /** 已登录用户领取一次性 SSE ticket（勿把长期 access_token 放进 EventSource URL） */
  @Post('ticket')
  createTicket(@Req() req: {authSessionId?: string}) {
    if (!req.authSessionId) throw new UnauthorizedException('会话已失效');
    return this.events.issueTicket(req.authSessionId);
  }

  @Public()
  @Sse('stream')
  async stream(@Query('ticket') ticket?: string): Promise<Observable<MessageEvent>> {
    const sid = typeof ticket === 'string' && await this.events.consumeTicket(ticket);
    if (!sid) throw new UnauthorizedException('SSE ticket 无效或已过期');
    const authorize = async () => {
      const user = await this.auth.resolveSessionUser(sid);
      return user ? workspaceKeys(user) : null;
    };
    const keys = await authorize();
    if (!keys) throw new UnauthorizedException('会话已失效');
    return this.events.subscribe(keys, authorize);
  }
}
