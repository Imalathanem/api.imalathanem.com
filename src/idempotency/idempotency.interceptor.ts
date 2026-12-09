import {
  BadRequestException,
  CallHandler,
  ConflictException,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  UnprocessableEntityException,
} from '@nestjs/common';
import { createHash } from 'crypto';
import { Request, Response } from 'express';
import { MongoServerError } from 'mongodb';
import { from, Observable, of, throwError } from 'rxjs';
import { catchError, mergeMap } from 'rxjs/operators';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { DatabaseService } from '../database/database.service';

export const IDEMPOTENCY_COLLECTION = 'idempotency_keys';
export const IDEMPOTENCY_HEADER = 'idempotency-key';
const MAX_KEY_LENGTH = 100;
const TTL_MS = 24 * 60 * 60 * 1000;
const DUPLICATE_KEY_ERROR = 11000;
const WRITE_METHODS = ['POST', 'PUT', 'PATCH'];

interface IdempotencyDocument {
  _id: string;
  requestHash: string;
  accessHash?: string;
  status: 'processing' | 'done';
  statusCode?: number;
  body?: unknown;
  expiresAt: Date;
}

/**
 * Mobil istemci baglanti kopunca ayni islemi tekrar gonderir. Istek
 * Idempotency-Key tasiyorsa ilk yanit 24 saat saklanir; ayni anahtar tekrar
 * gelirse islem yapilmaz, saklanan yanit doner. Baslik yoksa davranis ayni.
 *
 * AuditInterceptor'dan once kayitli olmali: tekrar gelen istek denetim
 * kaydina ikinci kez yazilmasin.
 */
@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  constructor(private readonly databaseService: DatabaseService) {}

  private collection() {
    return this.databaseService
      .getCatalogDb()
      .collection<IdempotencyDocument>(IDEMPOTENCY_COLLECTION);
  }

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const request = http.getRequest<Request & { user?: AuthenticatedUser }>();
    const response = http.getResponse<Response>();
    const header = request.headers[IDEMPOTENCY_HEADER];
    const key = Array.isArray(header) ? header[0] : header;

    // Kimliksiz uclarda anahtar kullanici bazli ayrilamaz; yok sayilir.
    if (!key || !WRITE_METHODS.includes(request.method) || !request.user) {
      return next.handle();
    }

    if (key.length > MAX_KEY_LENGTH) {
      throw new BadRequestException(
        `Idempotency-Key en fazla ${MAX_KEY_LENGTH} karakter olabilir`,
      );
    }

    // Not: multipart (dosya) gövdesi bu noktada henüz ayrıştırılmamıştır; dosya
    // içeriği özete girmez. İstemci her işlem için yeni anahtar ürettiğinden sorun değil.
    const id = `${request.user.userId}:${key}`;
    const requestHash = createHash('sha256')
      .update(
        `${request.method} ${request.originalUrl} ${JSON.stringify(request.body ?? {})}`,
      )
      .digest('hex');

    const accessHash = createHash('sha256')
      .update(
        JSON.stringify([
          request.user.role,
          [...(request.user.permissions ?? [])].sort(),
        ]),
      )
      .digest('hex');

    return from(
      this.claim(id, requestHash, accessHash, request.user.role === 'custom'),
    ).pipe(
      mergeMap((stored) => {
        if (stored) {
          response.status(stored.statusCode ?? 200);
          return of(stored.body);
        }

        return next.handle().pipe(
          mergeMap((body) =>
            from(
              this.collection().updateOne(
                { _id: id },
                {
                  $set: {
                    status: 'done',
                    statusCode: response.statusCode,
                    body: body ?? null,
                  },
                },
              ),
            ).pipe(mergeMap(() => of(body))),
          ),
          // Hata saklanmaz: istemci duzeltip ayni anahtarla tekrar deneyebilir.
          catchError((error: unknown) =>
            from(this.collection().deleteOne({ _id: id })).pipe(
              mergeMap(() => throwError(() => error)),
            ),
          ),
        );
      }),
    );
  }

  /**
   * Anahtari atomik olarak "isleniyor" diye ayirir. Daha once tamamlanmissa
   * saklanan yaniti dondurur; yeni ise null.
   */
  private async claim(
    id: string,
    requestHash: string,
    accessHash: string,
    customRole: boolean,
  ): Promise<IdempotencyDocument | null> {
    try {
      await this.collection().insertOne({
        _id: id,
        requestHash,
        accessHash,
        status: 'processing',
        expiresAt: new Date(Date.now() + TTL_MS),
      });
      return null;
    } catch (error) {
      if (
        !(error instanceof MongoServerError) ||
        error.code !== DUPLICATE_KEY_ERROR
      ) {
        throw error;
      }
    }

    const existing = await this.collection().findOne({ _id: id });

    if (!existing) {
      // Onceki deneme hata verip silindi; bu istek yeniden sahiplensin.
      return this.claim(id, requestHash, accessHash, customRole);
    }

    if (existing.requestHash !== requestHash) {
      throw new UnprocessableEntityException(
        'Bu işlem anahtarı farklı bir istekle kullanılmış',
      );
    }

    // Role changes may restrict fields in a previously cached response.
    if (existing.accessHash ? existing.accessHash !== accessHash : customRole) {
      throw new ConflictException(
        'Yetkiler değiştiği için önceki işlem yanıtı gösterilemiyor',
      );
    }

    if (existing.status === 'processing') {
      throw new ConflictException(
        'İstek işleniyor, biraz sonra tekrar deneyin',
      );
    }

    return existing;
  }
}
