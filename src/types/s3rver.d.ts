/**
 * s3rver tip tanimi yayinlamiyor; testte kullandigimiz yuzeyi burada tanimliyoruz.
 * Yalnizca gelistirme bagimliligi — uretim kodunda kullanilmaz.
 */
declare module 's3rver' {
  interface S3rverOptions {
    port?: number;
    address?: string;
    silent?: boolean;
    directory: string;
    configureBuckets?: { name: string; configs: string[] }[];
  }

  class S3rver {
    constructor(options: S3rverOptions);
    run(): Promise<unknown>;
    close(): Promise<unknown>;
  }

  export = S3rver;
}
