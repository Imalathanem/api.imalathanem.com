import { ObjectId } from 'mongodb';
import { PaginationInput } from '../../common/pagination/pagination';
import { ProcessStep } from '../../common/process/process.constants';
import {
  WorkOrderStepData,
  WorkOrderStepStatus,
} from '../../common/work-order/work-order-step.constants';
import { OlcuLineComputed } from '../../common/work-order/olcu-line.utils';
import {
  DiscountType,
  QuoteVatRate,
} from '../../common/work-order/quote.utils';
import {
  QuoteStatus,
  WorkOrderSort,
  WorkOrderStatus,
  WorkOrderUnit,
} from '../../common/work-order/work-order.constants';

export type WorkOrderActivityType =
  'created' | 'status' | 'note' | 'quote' | 'step';

export interface WorkOrderQuoteDocument {
  id: string;
  /** Is emri icinde sirali teklif numarasi; ekleme sirasinda atomik uretilir. */
  no: number;
  title: string;
  /**
   * Kalemler, ara toplam, iskonto ve KDV sonradan eklendi: eski tekliflerde
   * yok. Eski teklif tek tutarlidir (subtotal = amount, KDV 0).
   */
  lines?: OlcuLineComputed[];
  subtotal?: number;
  discount?: number;
  discountType?: DiscountType;
  discountValue?: number;
  vatRate?: QuoteVatRate;
  vatAmount?: number;
  /** Musterinin odeyecegi tutar (KDV dahil); cari ve onay bu tutarla yurur. */
  amount: number;
  validUntil: Date | null;
  note: string | null;
  status: QuoteStatus;
  createdAt: Date;
  createdBy: string;
  decidedAt: Date | null;
  decidedBy: string | null;
}

export interface WorkOrderQuoteResponse {
  id: string;
  no: number;
  title: string;
  lines: OlcuLineComputed[];
  subtotal: number;
  discount: number;
  discountType?: DiscountType;
  discountValue?: number;
  vatRate: QuoteVatRate;
  vatAmount: number;
  amount: number;
  validUntil: string | null;
  note: string | null;
  status: QuoteStatus;
  createdAt: string;
  createdBy: string;
  decidedAt: string | null;
  decidedBy: string | null;
}

export interface WorkOrderActivityDocument {
  id: string;
  at: Date;
  actorName: string;
  type: WorkOrderActivityType;
  message: string;
}

/**
 * Is emri acilirken organizasyonun o anki surec adimlari kopyalanir.
 * Ayarlar'da sonradan yapilan siralama degisikligi devam eden isi bozmasin
 * diye sira burada donar.
 */
export interface WorkOrderStepDocument {
  key: ProcessStep;
  /** 0-tabanli; dizideki fiziksel sira ile ayni tutulur. */
  order: number;
  status: WorkOrderStepStatus;
  data: WorkOrderStepData | null;
  savedAt: Date | null;
  savedBy: string | null;
}

export interface WorkOrderStepResponse {
  key: ProcessStep;
  order: number;
  status: WorkOrderStepStatus;
  data: Record<string, unknown> | null;
  savedAt: string | null;
  savedBy: string | null;
}

export interface WorkOrderDocument {
  _id: ObjectId;
  organizationId: ObjectId;
  code: string;
  /** Isin kisa basligi. Alan sonradan eklendi: eski kayitlarda yok. */
  title: string;
  /** Cari karta referans. Eski kayitlarda null olabilir. */
  customerId: ObjectId | null;
  customerName: string;
  /** Stok kartina referans. Serbest metinle acilan eski kayitlarda null. */
  productId: ObjectId | null;
  /** Acilista bilinmeyebilir; girilmemisse bos string. */
  productName: string;
  /** Acilista girilmemis olabilir; sonradan duzenleme ile doldurulur. */
  quantity: number | null;
  unit: WorkOrderUnit | null;
  status: WorkOrderStatus;
  progress: number;
  /** Acilista bilinmeyebilir; sonradan duzenleme ile doldurulur. */
  dueDate: Date | null;
  assigneeName: string | null;
  note: string | null;
  quotes: WorkOrderQuoteDocument[];
  /**
   * Onayli teklifin id'si ve tutari. Ikisi de quotes dizisinden turetilir —
   * guncelleme tek bir aggregation pipeline icinde yapildigi icin dizi ile
   * bu alanlar hicbir zaman celiskiye dusemez.
   */
  approvedQuoteId: string | null;
  approvedAmount: number | null;
  /**
   * Alan sonradan eklendi: eski kayitlarda yok. Bos dizi "sihirbaz yok,
   * eski durum ilerletme akisi gecerli" demektir.
   */
  steps: WorkOrderStepDocument[];
  activity: WorkOrderActivityDocument[];
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface WorkOrderActivityResponse {
  id: string;
  at: string;
  actorName: string;
  type: WorkOrderActivityType;
  message: string;
}

export interface WorkOrderResponse {
  id: string;
  code: string;
  /** Eski kayitlarda alan yok; mapper bos string dondurur. */
  title: string;
  customerId: string | null;
  customerName: string;
  productId: string | null;
  productName: string;
  quantity: number | null;
  unit: WorkOrderUnit | null;
  status: WorkOrderStatus;
  progress: number;
  dueDate: string | null;
  createdAt: string;
  updatedAt: string;
  assigneeName: string | null;
  note: string | null;
  quotes: WorkOrderQuoteResponse[];
  approvedQuoteId: string | null;
  approvedAmount: number | null;
  steps: WorkOrderStepResponse[];
  activity: WorkOrderActivityResponse[];
}

export interface AddQuoteInput {
  title: string;
  /** Verilmezse kalemsiz teklif: ara toplam = tutar, KDV ve iskonto 0. */
  lines?: OlcuLineComputed[];
  subtotal?: number;
  discount?: number;
  discountType?: DiscountType;
  discountValue?: number;
  vatRate?: QuoteVatRate;
  vatAmount?: number;
  amount: number;
  validUntil: Date | null;
  note: string | null;
  actorName: string;
}

export interface SaveStepInput {
  key: ProcessStep;
  data: WorkOrderStepData | null;
  /** Uretim adimi is emrinin ust duzey alanlarini da gunceller. */
  fields?: UpdateWorkOrderInput;
  actorName: string;
}

export interface WorkOrderStatsResponse {
  open: number;
  running: number;
  shipping: number;
  completed: number;
}

export interface WorkOrderListFilters extends PaginationInput {
  search?: string;
  customerId?: ObjectId;
  status?: WorkOrderStatus | 'hepsi';
  sort?: WorkOrderSort;
  limit?: number;
}

export interface UpdateWorkOrderInput {
  title?: string;
  customerId?: ObjectId | null;
  customerName?: string;
  productId?: ObjectId | null;
  productName?: string;
  quantity?: number | null;
  unit?: WorkOrderUnit | null;
  dueDate?: Date;
  assigneeName?: string | null;
  note?: string | null;
}

export interface CreateWorkOrderInput {
  organizationId: ObjectId;
  title: string;
  customerId: ObjectId | null;
  customerName: string;
  productId: ObjectId | null;
  productName: string;
  quantity: number | null;
  unit: WorkOrderUnit | null;
  dueDate: Date | null;
  assigneeName: string | null;
  note: string | null;
  /** Is emri acilirken organizasyondan kopyalanan surec adimlari. */
  processSteps: ProcessStep[];
  actorName: string;
}
