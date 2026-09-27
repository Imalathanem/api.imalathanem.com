import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Validate,
  ValidateIf,
  ValidateNested,
  ValidationArguments,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';
import { OlcuLineDto } from './olcu-line.dto';

@ValidatorConstraint({ name: 'olcuContent', async: false })
class OlcuContentConstraint implements ValidatorConstraintInterface {
  validate(_: unknown, args: ValidationArguments): boolean {
    const body = args.object as OlcuStepDto;
    const hasDimensions =
      typeof body.dimensions === 'string' && body.dimensions.trim().length > 0;
    const hasLines = Array.isArray(body.lines) && body.lines.length > 0;
    return hasDimensions || hasLines;
  }

  defaultMessage(): string {
    return 'En az bir ölçü satırı girin';
  }
}

export class OlcuStepDto {
  /** Olcunun alindigi tarih; sahada sonradan girilebilir. */
  @IsOptional()
  @IsDateString({}, { message: 'Geçerli bir ölçü tarihi girin' })
  measuredAt?: string | null;

  /** Eski kayitlar icin serbest metin; yeni akista satirlar tercih edilir. */
  @ValidateIf((body: OlcuStepDto) => !body.lines?.length)
  @IsString()
  @IsNotEmpty({ message: 'Ölçüleri girin' })
  @MaxLength(1000)
  dimensions?: string;

  @ValidateIf((body: OlcuStepDto) => !body.dimensions?.trim())
  @IsArray()
  @ArrayMinSize(1, { message: 'En az bir ölçü satırı girin' })
  @ValidateNested({ each: true })
  @Type(() => OlcuLineDto)
  lines?: OlcuLineDto[];

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;

  @Validate(OlcuContentConstraint)
  private readonly _olcuContentCheck?: undefined;
}
