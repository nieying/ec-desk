import {BadRequestException, Inject, Injectable} from '@nestjs/common';
import type {ActiveSession, ParamAtom, ProductDef, QuoteConfig} from '@ec-desk/shared';
import {requireSide} from '../../common/session';
import {PrismaService} from '../../infra/prisma.service';
import {SeedService} from '../system/seed.service';

@Injectable()
export class CatalogService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SeedService) private readonly seed: SeedService,
  ) {}

  async saveParam(session: ActiveSession, input: ParamAtom) {
    requireSide(session, 'desk');
    const conflict = await this.prisma.paramAtom.findFirst({
      where: {key: input.key, id: {not: input.id}},
    });
    if (conflict) throw new BadRequestException('Parameter key already exists');

    await this.prisma.paramAtom.upsert({
      where: {id: input.id},
      update: {
        key: input.key,
        backendKey: input.backendKey || input.key,
        title: input.title,
        group: input.group,
        valueType: input.valueType,
        options: input.options as unknown as object,
        suffix: input.suffix,
        pattern: input.pattern,
        defaultValue: input.defaultValue,
        custom: input.custom,
      },
      create: {
        id: input.id,
        key: input.key,
        backendKey: input.backendKey || input.key,
        title: input.title,
        group: input.group,
        valueType: input.valueType,
        options: input.options as unknown as object,
        suffix: input.suffix,
        pattern: input.pattern,
        defaultValue: input.defaultValue,
        custom: input.custom,
        sortOrder: 999,
      },
    });
    return input;
  }

  async removeParam(session: ActiveSession, id: string) {
    requireSide(session, 'desk');
    await this.prisma.paramAtom.delete({where: {id}}).catch(() => undefined);
    const products = await this.prisma.productDef.findMany();
    for (const p of products) {
      const paramIds = (p.paramIds as string[]).filter((pid) => pid !== id);
      const quote = p.quote as unknown as QuoteConfig;
      await this.prisma.productDef.update({
        where: {id: p.id},
        data: {
          paramIds: paramIds as unknown as object,
          quote: {
            solveFor: quote.solveFor.filter((pid) => pid !== id),
            common: quote.common.filter((pid) => pid !== id),
            advanced: quote.advanced.filter((pid) => pid !== id),
          } as unknown as object,
        },
      });
    }
    return {ok: true};
  }

  async saveProduct(session: ActiveSession, input: ProductDef) {
    requireSide(session, 'desk');
    const conflict = await this.prisma.productDef.findFirst({
      where: {code: input.code, id: {not: input.id}},
    });
    if (conflict) throw new BadRequestException('Product code already exists');

    await this.prisma.productDef.upsert({
      where: {id: input.id},
      update: {
        code: input.code,
        name: input.name,
        category: input.category,
        paramIds: input.paramIds as unknown as object,
        quote: input.quote as unknown as object,
        custom: input.custom,
      },
      create: {
        id: input.id,
        code: input.code,
        name: input.name,
        category: input.category,
        paramIds: input.paramIds as unknown as object,
        quote: input.quote as unknown as object,
        custom: input.custom,
        sortOrder: 999,
      },
    });
    return input;
  }

  async removeProduct(session: ActiveSession, id: string) {
    requireSide(session, 'desk');
    await this.prisma.productDef.delete({where: {id}}).catch(() => undefined);
    return {ok: true};
  }

  async resetCatalog(session: ActiveSession) {
    requireSide(session, 'desk');
    return this.seed.resetCatalogOnly();
  }
}
