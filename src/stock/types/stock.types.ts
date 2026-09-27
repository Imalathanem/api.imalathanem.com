import { ObjectId } from 'mongodb';
import { PaginationInput } from '../../common/pagination/pagination';
import {
  StockMovementType,
  StockSort,
  StockTone,
  StockUnit,
} from '../../common/stock/stock.constants';
import { StockUnitPrices } from '../../common/stock/stock-unit-prices.utils';

/** 'created' yalnızca açılış kaydı için; kullanıcı hareketleri giriş/çıkıştır. */
export type StockMovementKind = StockMovementType | 'created';

export interface StockMovementDocument {
  id: string;
  at: Date;
  actorName: string;
  type: StockMovementKind;
  quantity: number;
  message: string;
}

export interface StockDocument {
  _id: ObjectId;
  organizationId: ObjectId;
  code: string;
  name: string;
  sku: string;
  quantity: number;
  /** Stok takip birimi: quantity her zaman bu birimden. units icinde olmali. */
  unit: StockUnit;
  /**
   * Urunun is emrinde secilebilecegi birimler. Bir urun hem metre hem m²
   * olarak siparis edilebilir; miktar donusumu yapilmaz, secim bilgi amaclidir.
   * Eski kayitlarda alan yok — okurken [unit] varsayilir.
   */
  units: StockUnit[];
  minLevel: number;
  location: string;
  note: string | null;
  /** Birim basina satis fiyatlari (TRY). Eski kayitlarda yok — okurken turetilir. */
  unitPrices?: StockUnitPrices;
  /** @deprecated unitPrices kullanin. Okuma uyumlulugu icin birakildi. */
  unitPrice?: number;
  movements: StockMovementDocument[];
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface StockMovementResponse {
  id: string;
  at: string;
  actorName: string;
  type: StockMovementKind;
  quantity: number;
  message: string;
}

export interface StockResponse {
  id: string;
  code: string;
  name: string;
  sku: string;
  quantity: number;
  unit: StockUnit;
  units: StockUnit[];
  minLevel: number;
  location: string;
  createdAt: string;
  updatedAt: string;
  note: string | null;
  unitPrices: StockUnitPrices;
  movements: StockMovementResponse[];
}

export interface StockStatsResponse {
  total: number;
  critical: number;
  empty: number;
}

export interface StockListFilters extends PaginationInput {
  search?: string;
  tone?: StockTone | 'hepsi';
  sort?: StockSort;
  limit?: number;
}

export interface CreateStockInput {
  organizationId: ObjectId;
  name: string;
  sku: string;
  quantity: number;
  unit: StockUnit;
  units: StockUnit[];
  minLevel: number;
  location: string;
  note: string | null;
  unitPrices: StockUnitPrices;
  actorName: string;
}

export interface UpdateStockInput {
  name?: string;
  sku?: string;
  unit?: StockUnit;
  units?: StockUnit[];
  minLevel?: number;
  location?: string;
  note?: string | null;
  unitPrices?: StockUnitPrices;
}

export interface AddStockMovementInput {
  type: StockMovementType;
  quantity: number;
  note: string | null;
  actorName: string;
}
