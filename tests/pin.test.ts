import { beforeAll, describe, expect, it } from 'vitest';
import { buatPinSementara, cekPinBaru, hashPin, hashPinLama, jenisHash, verifikasiPin } from '@/lib/auth/pin';

beforeAll(() => {
  process.env.PIN_PEPPER = 'pepper-uji-minimal-enam-belas-karakter';
  process.env.LEGACY_PIN_PEPPER = 'pepper-lama-uji';
});

describe('cekPinBaru', () => {
  it.each(['111111', '000000', '123456', '890123', '654321', '210987', '121212', '123123', '12345', 'abcdef'])(
    'menolak %s',
    (pin) => expect(cekPinBaru(pin)).not.toBeNull(),
  );
  it.each(['482915', '102938', '775301'])('menerima %s', (pin) => expect(cekPinBaru(pin)).toBeNull());
  it('PIN sementara selalu lolos aturan', () => {
    for (let i = 0; i < 200; i++) expect(cekPinBaru(buatPinSementara())).toBeNull();
  });
});

describe('hash & verifikasi', () => {
  it('argon2id: benar cocok, salah tidak', async () => {
    const h = await hashPin('482915');
    expect(h.startsWith('$argon2id$')).toBe(true);
    expect(await verifikasiPin('482915', h, null)).toEqual({ cocok: true, perluUpgrade: false });
    expect((await verifikasiPin('482916', h, null)).cocok).toBe(false);
  });

  it('hash lama v2$ (N=100) diverifikasi lalu minta upgrade', async () => {
    const h = 'v2$' + hashPinLama('482915', 'garam', 'pepper-lama-uji', 100);
    expect(jenisHash(h)).toBe('LAMA_V2');
    expect(await verifikasiPin('482915', h, 'garam')).toEqual({ cocok: true, perluUpgrade: true });
    expect((await verifikasiPin('000001', h, 'garam')).cocok).toBe(false);
  });

  it('hash lama tanpa awalan (N=1000)', async () => {
    const h = hashPinLama('482915', 'garam', 'pepper-lama-uji', 1000);
    expect(jenisHash(h)).toBe('LAMA_V1');
    expect(await verifikasiPin('482915', h, 'garam')).toEqual({ cocok: true, perluUpgrade: true });
  });

  it('pepper lama tidak ada → tidak bisa diverifikasi', async () => {
    const simpan = process.env.LEGACY_PIN_PEPPER;
    delete process.env.LEGACY_PIN_PEPPER;
    const h = 'v2$' + hashPinLama('482915', 'garam', 'x', 100);
    expect(await verifikasiPin('482915', h, 'garam')).toEqual({ cocok: false, alasan: 'PEPPER_LAMA_TIDAK_ADA' });
    process.env.LEGACY_PIN_PEPPER = simpan;
  });
});
