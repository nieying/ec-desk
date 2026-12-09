import 'reflect-metadata';
import {NestFactory} from '@nestjs/core';
import type {NestExpressApplication} from '@nestjs/platform-express';
import {AppModule} from './app.module';
import {
  assertRuntimeConfig,
  isDemoFeaturesEnabled,
  isProductionEnv,
  resolveCorsOrigin,
  resolveListenHost,
} from './common/runtime-config';

async function bootstrap() {
  assertRuntimeConfig();

  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.setGlobalPrefix('api');
  // 3 MB 的 Final TS 经 Base64 编码后约为 4 MB，控制器仍限制附件大小。
  app.useBodyParser('json', {limit: '5mb'});
  // 全局 ValidationPipe 待控制器改为 class DTO 后再启用（tsx watch 不 emitDecoratorMetadata）
  app.enableCors({origin: resolveCorsOrigin(), credentials: true});

  const port = Number(process.env.PORT || 3001);
  const host = resolveListenHost();
  await app.listen(port, host);
  // eslint-disable-next-line no-console
  console.log(
    `S&P API listening on http://${host}:${port}/api` +
      ` (env=${isProductionEnv() ? 'production' : process.env.NODE_ENV || 'development'}` +
      `, demoFeatures=${isDemoFeaturesEnabled()})`,
  );
}

bootstrap();
