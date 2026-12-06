// Pix — código copia-e-cola (BR Code / EMV) gerado no aparelho, sem gateway e
// sem custo: o morador copia o código, cola no app do banco e paga. O
// comerciante recebe na chave Pix dele. Formato do Banco Central (EMV):
// cada campo é ID (2 dígitos) + tamanho (2 dígitos) + valor; o CRC16-CCITT
// fecha o payload. Sem servidor, sem taxa, sem conta em gateway.

/** CRC16-CCITT (init 0xFFFF, poly 0x1021) — retorna 4 hex maiúsculos. */
export function crc16ccitt(data: string): string {
  let crc = 0xffff;
  for (let i = 0; i < data.length; i++) {
    crc ^= data.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      crc = (crc & 0x8000) !== 0 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function field(id: string, value: string): string {
  return `${id}${String(value.length).padStart(2, '0')}${value}`;
}

export interface PixPayloadInput {
  /** Chave Pix do recebedor (CPF, CNPJ, telefone, e-mail ou aleatória). */
  pixKey: string;
  /** Nome do recebedor (máx. 25 caracteres — truncado). */
  merchantName: string;
  /** Cidade (máx. 15 caracteres — truncada). */
  merchantCity: string;
  /** Valor em centavos. 0/null = sem valor (quem paga digita). */
  amountCentavos?: number | null;
  /** Identificador da transação (máx. 25, só [a-zA-Z0-9]). */
  txid?: string;
}

/** Gera o código Pix copia-e-cola completo (com CRC). */
export function buildPixPayload(input: PixPayloadInput): string {
  const key = input.pixKey.trim();
  if (!key) throw new Error('Chave Pix obrigatória.');
  const name = input.merchantName.trim().slice(0, 25);
  if (!name) throw new Error('Nome do recebedor obrigatório.');
  const city = (input.merchantCity || 'Francisco Dumont').trim().slice(0, 15);
  const txid = (input.txid ?? 'CHICOAI')
    .replace(/[^a-zA-Z0-9]/g, '')
    .slice(0, 25) || 'CHICOAI';

  const gui = field('00', 'br.gov.bcb.pix');
  const keyField = field('01', key);
  const merchantAccount = field('26', gui + keyField);

  let payload = '';
  payload += field('00', '01'); // Payload Format Indicator
  payload += field('01', '11'); // Point of Initiation: 11 = estático (valor fixo)
  payload += merchantAccount;
  payload += field('52', '0000'); // Merchant Category Code
  payload += field('53', '986'); // Moeda: 986 = BRL
  if (input.amountCentavos && input.amountCentavos > 0) {
    payload += field('54', (input.amountCentavos / 100).toFixed(2));
  }
  payload += field('58', 'BR');
  payload += field('59', name);
  payload += field('60', city);
  payload += field('62', field('05', txid));
  payload += '6304';
  payload += crc16ccitt(payload);
  return payload;
}

/** Valida um payload Pix (recalcula o CRC). */
export function isValidPixPayload(payload: string): boolean {
  if (!payload || payload.length < 8 || !payload.endsWith(payload.slice(-4))) return false;
  const body = payload.slice(0, -4);
  const crc = payload.slice(-4);
  return crc16ccitt(body) === crc.toUpperCase();
}
