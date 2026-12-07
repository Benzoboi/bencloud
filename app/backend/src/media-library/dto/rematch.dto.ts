import { Matches } from 'class-validator';

/** Kézi újrapárosítás (10.6 alfejezet): a felhasználó által kiválasztott IMDb-azonosító. */
export class RematchDto {
  @Matches(/^tt\d{6,10}$/, {
    message:
      'Az IMDb-azonosító formátuma érvénytelen (várt formátum: tt1234567).',
  })
  imdbId: string;
}
