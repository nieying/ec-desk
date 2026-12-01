import {defineStore} from 'pinia';
import {api} from '@/api/client';
import {createSeed, emptyQuote, type Catalog, type ParamAtom, type ProductDef, type QuoteConfig} from '@ec-desk/shared';

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value));
}

function normalizeQuote(quote: QuoteConfig | undefined, allowed: Set<string>): QuoteConfig {
  const source = quote ?? emptyQuote();
  const keep = (ids: string[] | undefined) => (ids ?? []).filter((id) => allowed.has(id));
  return {solveFor: keep(source.solveFor), common: keep(source.common), advanced: keep(source.advanced)};
}

export const useCatalog = defineStore('catalog', {
  state: (): Catalog => createSeed(),
  actions: {
    hydrate(catalog: Catalog) {
      this.params = catalog.params;
      this.products = catalog.products;
    },
    async reset() {
      const fresh = await api.resetCatalog();
      this.hydrate(fresh);
    },
    async saveParam(input: ParamAtom) {
      const payload = clone(input);
      const saved = await api.saveParam(payload);
      const index = this.params.findIndex((item) => item.id === saved.id);
      if (index === -1) this.params.push(saved);
      else this.params[index] = saved;
    },
    async removeParam(id: string) {
      await api.removeParam(id);
      this.params = this.params.filter((item) => item.id !== id);
      this.products.forEach((product) => {
        product.paramIds = product.paramIds.filter((paramId) => paramId !== id);
        product.quote = normalizeQuote(product.quote, new Set(product.paramIds));
      });
    },
    async saveProduct(input: ProductDef) {
      const payload = clone(input);
      const saved = await api.saveProduct(payload);
      const index = this.products.findIndex((item) => item.id === saved.id);
      if (index === -1) this.products.push(saved);
      else this.products[index] = saved;
    },
    async removeProduct(id: string) {
      await api.removeProduct(id);
      this.products = this.products.filter((item) => item.id !== id);
    },
  },
});
