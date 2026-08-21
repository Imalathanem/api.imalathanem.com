import { ArrayMinSize, IsArray, IsIn } from 'class-validator';
import {
  PROCESS_STEPS,
  ProcessStep,
} from '../../common/process/process.constants';

export class UpdateProcessStepsDto {
  @IsArray({ message: 'Adımlar bir dizi olmalıdır' })
  @ArrayMinSize(1, { message: 'En az bir süreç adımı seçmelisiniz' })
  @IsIn(PROCESS_STEPS, {
    each: true,
    message: 'Geçersiz süreç adımı',
  })
  steps!: ProcessStep[];
}
