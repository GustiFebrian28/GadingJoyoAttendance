import { relations } from "drizzle-orm/relations";
import { appUser, sesi, shift, karyawan, lokasi, riwayatTarif, jadwal, ketidakhadiran, payrollRun, payrollDetail, absensi, pengajuanKoreksi, perhitunganHarian, persetujuanLembur, komponenGaji, kasbon, mutasiKasbon, settlement, pembayaran, slipGaji } from "./schema";

export const sesiRelations = relations(sesi, ({one}) => ({
	appUser: one(appUser, {
		fields: [sesi.userId],
		references: [appUser.userId]
	}),
}));

export const appUserRelations = relations(appUser, ({one, many}) => ({
	sesis: many(sesi),
	karyawan: one(karyawan, {
		fields: [appUser.employeeId],
		references: [karyawan.employeeId]
	}),
}));

export const karyawanRelations = relations(karyawan, ({one, many}) => ({
	shift: one(shift, {
		fields: [karyawan.defaultShiftId],
		references: [shift.shiftId]
	}),
	lokasi: one(lokasi, {
		fields: [karyawan.defaultLocationId],
		references: [lokasi.locationId]
	}),
	riwayatTarifs: many(riwayatTarif),
	jadwals: many(jadwal),
	ketidakhadirans: many(ketidakhadiran),
	appUsers: many(appUser),
	payrollDetails: many(payrollDetail),
	absensis: many(absensi),
	perhitunganHarians: many(perhitunganHarian),
	pengajuanKoreksis: many(pengajuanKoreksi),
	persetujuanLemburs: many(persetujuanLembur),
	komponenGajis: many(komponenGaji),
	kasbons: many(kasbon),
	mutasiKasbons: many(mutasiKasbon),
	settlements: many(settlement),
	pembayarans: many(pembayaran),
	slipGajis: many(slipGaji),
}));

export const shiftRelations = relations(shift, ({many}) => ({
	karyawans: many(karyawan),
	jadwals: many(jadwal),
	absensis: many(absensi),
	perhitunganHarians: many(perhitunganHarian),
}));

export const lokasiRelations = relations(lokasi, ({many}) => ({
	karyawans: many(karyawan),
	jadwals: many(jadwal),
	absensis: many(absensi),
	perhitunganHarians: many(perhitunganHarian),
	pengajuanKoreksis: many(pengajuanKoreksi),
}));

export const riwayatTarifRelations = relations(riwayatTarif, ({one}) => ({
	karyawan: one(karyawan, {
		fields: [riwayatTarif.employeeId],
		references: [karyawan.employeeId]
	}),
}));

export const jadwalRelations = relations(jadwal, ({one}) => ({
	karyawan: one(karyawan, {
		fields: [jadwal.employeeId],
		references: [karyawan.employeeId]
	}),
	shift: one(shift, {
		fields: [jadwal.shiftId],
		references: [shift.shiftId]
	}),
	lokasi: one(lokasi, {
		fields: [jadwal.locationId],
		references: [lokasi.locationId]
	}),
}));

export const ketidakhadiranRelations = relations(ketidakhadiran, ({one}) => ({
	karyawan: one(karyawan, {
		fields: [ketidakhadiran.employeeId],
		references: [karyawan.employeeId]
	}),
}));

export const payrollDetailRelations = relations(payrollDetail, ({one, many}) => ({
	payrollRun: one(payrollRun, {
		fields: [payrollDetail.payrollRunId],
		references: [payrollRun.payrollRunId]
	}),
	karyawan: one(karyawan, {
		fields: [payrollDetail.employeeId],
		references: [karyawan.employeeId]
	}),
	perhitunganHarians: many(perhitunganHarian),
	komponenGajis: many(komponenGaji),
	mutasiKasbons: many(mutasiKasbon),
	settlements: many(settlement),
	pembayarans: many(pembayaran),
	slipGajis: many(slipGaji),
}));

export const payrollRunRelations = relations(payrollRun, ({many}) => ({
	payrollDetails: many(payrollDetail),
	settlements: many(settlement),
}));

export const absensiRelations = relations(absensi, ({one, many}) => ({
	karyawan: one(karyawan, {
		fields: [absensi.employeeId],
		references: [karyawan.employeeId]
	}),
	shift: one(shift, {
		fields: [absensi.shiftId],
		references: [shift.shiftId]
	}),
	lokasi: one(lokasi, {
		fields: [absensi.locationId],
		references: [lokasi.locationId]
	}),
	absensi: one(absensi, {
		fields: [absensi.supersededBy],
		references: [absensi.attendanceId],
		relationName: "absensi_supersededBy_absensi_attendanceId"
	}),
	absensis: many(absensi, {
		relationName: "absensi_supersededBy_absensi_attendanceId"
	}),
	pengajuanKoreksi: one(pengajuanKoreksi, {
		fields: [absensi.correctionId],
		references: [pengajuanKoreksi.correctionId],
		relationName: "absensi_correctionId_pengajuanKoreksi_correctionId"
	}),
	perhitunganHarians_clockInAttendanceId: many(perhitunganHarian, {
		relationName: "perhitunganHarian_clockInAttendanceId_absensi_attendanceId"
	}),
	perhitunganHarians_clockOutAttendanceId: many(perhitunganHarian, {
		relationName: "perhitunganHarian_clockOutAttendanceId_absensi_attendanceId"
	}),
	pengajuanKoreksis_attendanceId: many(pengajuanKoreksi, {
		relationName: "pengajuanKoreksi_attendanceId_absensi_attendanceId"
	}),
	pengajuanKoreksis_resultAttendanceId: many(pengajuanKoreksi, {
		relationName: "pengajuanKoreksi_resultAttendanceId_absensi_attendanceId"
	}),
}));

export const pengajuanKoreksiRelations = relations(pengajuanKoreksi, ({one, many}) => ({
	absensis: many(absensi, {
		relationName: "absensi_correctionId_pengajuanKoreksi_correctionId"
	}),
	karyawan: one(karyawan, {
		fields: [pengajuanKoreksi.employeeId],
		references: [karyawan.employeeId]
	}),
	absensi_attendanceId: one(absensi, {
		fields: [pengajuanKoreksi.attendanceId],
		references: [absensi.attendanceId],
		relationName: "pengajuanKoreksi_attendanceId_absensi_attendanceId"
	}),
	lokasi: one(lokasi, {
		fields: [pengajuanKoreksi.requestedLocationId],
		references: [lokasi.locationId]
	}),
	absensi_resultAttendanceId: one(absensi, {
		fields: [pengajuanKoreksi.resultAttendanceId],
		references: [absensi.attendanceId],
		relationName: "pengajuanKoreksi_resultAttendanceId_absensi_attendanceId"
	}),
}));

export const perhitunganHarianRelations = relations(perhitunganHarian, ({one, many}) => ({
	karyawan: one(karyawan, {
		fields: [perhitunganHarian.employeeId],
		references: [karyawan.employeeId]
	}),
	shift: one(shift, {
		fields: [perhitunganHarian.shiftId],
		references: [shift.shiftId]
	}),
	lokasi: one(lokasi, {
		fields: [perhitunganHarian.locationId],
		references: [lokasi.locationId]
	}),
	absensi_clockInAttendanceId: one(absensi, {
		fields: [perhitunganHarian.clockInAttendanceId],
		references: [absensi.attendanceId],
		relationName: "perhitunganHarian_clockInAttendanceId_absensi_attendanceId"
	}),
	absensi_clockOutAttendanceId: one(absensi, {
		fields: [perhitunganHarian.clockOutAttendanceId],
		references: [absensi.attendanceId],
		relationName: "perhitunganHarian_clockOutAttendanceId_absensi_attendanceId"
	}),
	payrollDetail: one(payrollDetail, {
		fields: [perhitunganHarian.payrollId],
		references: [payrollDetail.payrollId]
	}),
	persetujuanLemburs: many(persetujuanLembur),
}));

export const persetujuanLemburRelations = relations(persetujuanLembur, ({one}) => ({
	karyawan: one(karyawan, {
		fields: [persetujuanLembur.employeeId],
		references: [karyawan.employeeId]
	}),
	perhitunganHarian: one(perhitunganHarian, {
		fields: [persetujuanLembur.dailyCalcId],
		references: [perhitunganHarian.dailyCalcId]
	}),
}));

export const komponenGajiRelations = relations(komponenGaji, ({one}) => ({
	karyawan: one(karyawan, {
		fields: [komponenGaji.employeeId],
		references: [karyawan.employeeId]
	}),
	payrollDetail: one(payrollDetail, {
		fields: [komponenGaji.payrollId],
		references: [payrollDetail.payrollId]
	}),
}));

export const kasbonRelations = relations(kasbon, ({one, many}) => ({
	karyawan: one(karyawan, {
		fields: [kasbon.employeeId],
		references: [karyawan.employeeId]
	}),
	mutasiKasbons: many(mutasiKasbon),
}));

export const mutasiKasbonRelations = relations(mutasiKasbon, ({one}) => ({
	kasbon: one(kasbon, {
		fields: [mutasiKasbon.kasbonId],
		references: [kasbon.kasbonId]
	}),
	karyawan: one(karyawan, {
		fields: [mutasiKasbon.employeeId],
		references: [karyawan.employeeId]
	}),
	payrollDetail: one(payrollDetail, {
		fields: [mutasiKasbon.payrollId],
		references: [payrollDetail.payrollId]
	}),
}));

export const settlementRelations = relations(settlement, ({one}) => ({
	karyawan: one(karyawan, {
		fields: [settlement.employeeId],
		references: [karyawan.employeeId]
	}),
	payrollRun: one(payrollRun, {
		fields: [settlement.payrollRunId],
		references: [payrollRun.payrollRunId]
	}),
	payrollDetail: one(payrollDetail, {
		fields: [settlement.payrollId],
		references: [payrollDetail.payrollId]
	}),
}));

export const pembayaranRelations = relations(pembayaran, ({one}) => ({
	payrollDetail: one(payrollDetail, {
		fields: [pembayaran.payrollId],
		references: [payrollDetail.payrollId]
	}),
	karyawan: one(karyawan, {
		fields: [pembayaran.employeeId],
		references: [karyawan.employeeId]
	}),
}));

export const slipGajiRelations = relations(slipGaji, ({one}) => ({
	payrollDetail: one(payrollDetail, {
		fields: [slipGaji.payrollId],
		references: [payrollDetail.payrollId]
	}),
	karyawan: one(karyawan, {
		fields: [slipGaji.employeeId],
		references: [karyawan.employeeId]
	}),
}));