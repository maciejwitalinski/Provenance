import { Module } from '@nestjs/common';
import { OuterProductService } from './outer-product.service.js';

@Module({
  providers: [OuterProductService],
  exports: [OuterProductService],
})
export class BarcodesModule {}