import { describe, expect, it } from 'vitest';
import { alasanTidakBoleh, penyetujuDariPemilik } from '@/lib/domain/hakPersetujuan';

const ADMIN = { role: 'ADMIN' as const, userId: 'USR-A', employeeId: 'GJ-002' };
const SPV = { role: 'SUPERVISOR' as const, userId: 'USR-S', employeeId: 'GJ-001' };
const EMP = { role: 'EMPLOYEE' as const, userId: 'USR-E', employeeId: 'GJ-003' };

describe('hak persetujuan (Bagian 4)', () => {
  it('penyetuju default: milik Supervisor → Admin; selain itu → Supervisor', () => {
    expect(penyetujuDariPemilik('SUPERVISOR')).toBe('ADMIN');
    expect(penyetujuDariPemilik('EMPLOYEE')).toBe('SUPERVISOR');
    expect(penyetujuDariPemilik('ADMIN')).toBe('SUPERVISOR');
    expect(penyetujuDariPemilik(null)).toBe('SUPERVISOR');
  });

  it('Supervisor memutuskan milik karyawan & Admin, tidak milik sendiri', () => {
    expect(alasanTidakBoleh(SPV, { employeeId: 'GJ-003', pemilikRole: 'EMPLOYEE' })).toBeNull();
    expect(alasanTidakBoleh(SPV, { employeeId: 'GJ-002', pemilikRole: 'ADMIN' })).toBeNull();
    expect(alasanTidakBoleh(SPV, { employeeId: 'GJ-001', pemilikRole: 'SUPERVISOR' })).toMatch(/milik sendiri/);
  });

  it('Admin hanya memutuskan milik Supervisor', () => {
    expect(alasanTidakBoleh(ADMIN, { employeeId: 'GJ-001', pemilikRole: 'SUPERVISOR' })).toBeNull();
    expect(alasanTidakBoleh(ADMIN, { employeeId: 'GJ-003', pemilikRole: 'EMPLOYEE' })).toMatch(/Supervisor/);
    expect(alasanTidakBoleh(ADMIN, { employeeId: 'GJ-002', pemilikRole: 'ADMIN' })).toMatch(/milik sendiri/);
  });

  it('karyawan tidak berhak sama sekali', () => {
    expect(alasanTidakBoleh(EMP, { employeeId: 'GJ-004', pemilikRole: 'EMPLOYEE' })).toMatch(/tidak berhak/);
  });

  it('pengajuan yang dibuat sendiri tidak bisa diputuskan sendiri (manual Admin untuk karyawan)', () => {
    // Supervisor menginput untuk karyawan lain berlaku langsung, tapi bila PENDING ia tetap tidak boleh menyetujui buatannya
    expect(alasanTidakBoleh(SPV, { employeeId: 'GJ-003', pemilikRole: 'EMPLOYEE', pengajuUserId: 'USR-S' })).toMatch(/Anda buat sendiri/);
  });

  it('penyetuju wajib yang tersimpan di pengajuan dihormati', () => {
    // Manual Supervisor untuk dirinya: wajib Admin
    expect(alasanTidakBoleh(ADMIN, { employeeId: 'GJ-001', pemilikRole: 'SUPERVISOR', pengajuUserId: 'USR-S', penyetujuWajib: 'ADMIN' })).toBeNull();
    // Manual Admin: wajib Supervisor
    expect(alasanTidakBoleh(SPV, { employeeId: 'GJ-003', pemilikRole: 'EMPLOYEE', pengajuUserId: 'USR-A', penyetujuWajib: 'SUPERVISOR' })).toBeNull();
    expect(alasanTidakBoleh(ADMIN, { employeeId: 'GJ-003', pemilikRole: 'EMPLOYEE', pengajuUserId: 'USR-A', penyetujuWajib: 'SUPERVISOR' })).toMatch(/Anda buat sendiri/);
  });
});
