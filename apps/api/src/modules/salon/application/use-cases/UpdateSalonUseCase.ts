import bcrypt from 'bcrypt';
import { injectable, inject } from 'tsyringe';
import { Rol } from '@pos-final/types';
import { AppDataSource } from '../../../../shared/database';
import { ConflictError, NotFoundError } from '../../../../shared/errors';
import { UsuarioEntity } from '../../../../infrastructure/persistence/entities/UsuarioEntity';
import type { ISalonRepository } from '../../domain/ports/ISalonRepository';
import type { SalonOutput } from '../dto/SalonDto';
import type { SalonEntity } from '../../../../infrastructure/persistence/entities/SalonEntity';

export interface UpdateSalonInput {
  nombre?: string;
  numeroWhatsApp?: string;
  nombreBot?: string;
  tonoVoz?: string;
  plan?: string;
  estado?: string;
  activo?: boolean;
  logoUrl?: string | null;
  colorPrimario?: string | null;
  colorSecundario?: string | null;
  colorDominante?: string | null;
  tema?: string | null;
  horasCancelacion?: number;
  ownerPassword?: string;
  ownerNombre?: string;
  ownerEmail?: string;
  ownerWhatsApp?: string;
}

@injectable()
export class UpdateSalonUseCase {
  constructor(
    @inject('ISalonRepository') private readonly salonRepo: ISalonRepository,
  ) {}

  async execute(id: number, data: UpdateSalonInput): Promise<SalonOutput> {
    const existing = await this.salonRepo.findById(id);
    if (!existing) {
      throw new NotFoundError(`Salón con id ${id} no encontrado`);
    }

    // If password provided, update the DUEÑA user's password
    const usuarioRepo = AppDataSource.getRepository(UsuarioEntity);
    const duena = await usuarioRepo.findOneBy({ salonId: id, rol: Rol.DUEÑA });
    if (duena) {
      // Changing the owner email must not steal another user's identity.
      if (data.ownerEmail && data.ownerEmail !== duena.email) {
        const existingEmail = await usuarioRepo.findOneBy({ email: data.ownerEmail });
        if (existingEmail && existingEmail.id !== duena.id) {
          throw new ConflictError(`Ya existe un usuario con el email ${data.ownerEmail}`);
        }
      }
      if (data.ownerPassword) {
        duena.passwordHash = await bcrypt.hash(data.ownerPassword, 12);
      }
      if (data.ownerNombre) {
        duena.nombre = data.ownerNombre;
      }
      if (data.ownerEmail) {
        duena.email = data.ownerEmail;
      }
      if (data.ownerWhatsApp) {
        duena.numeroWhatsApp = data.ownerWhatsApp;
      }
      await usuarioRepo.save(duena);
    }

    // Remove owner fields and undefined keys. Passing `{ key: undefined }` to
    // TypeORM would either set defaults or throw "update values missing"; a
    // settings form sends a partial payload, so only real changes are applied.
    const ownerKeys = new Set(['ownerPassword', 'ownerNombre', 'ownerEmail', 'ownerWhatsApp']);
    const salonData = Object.fromEntries(
      Object.entries(data).filter(
        ([key, value]) => value !== undefined && !ownerKeys.has(key),
      ),
    ) as Partial<SalonEntity>;

    let updated: SalonEntity | null = existing;
    if (Object.keys(salonData).length > 0) {
      updated = await this.salonRepo.update(id, salonData);
      if (!updated) {
        throw new NotFoundError(`Salón con id ${id} no encontrado después de actualizar`);
      }
    } else if (duena) {
      // Owner-only update: reload so the response reflects the new dueña data.
      updated = (await this.salonRepo.findById(id)) ?? existing;
    }
    if (!updated) {
      throw new NotFoundError(`Salón con id ${id} no encontrado después de actualizar`);
    }

    const duena2 = updated.usuarios?.find((u) => u.rol === Rol.DUEÑA);
    return {
      id: updated.id,
      nombre: updated.nombre,
      numeroWhatsApp: updated.numeroWhatsApp,
      nombreBot: updated.nombreBot,
      tonoVoz: updated.tonoVoz,
      plan: updated.plan,
      estado: updated.estado,
      activo: updated.activo,
      apiKeyN8n: updated.apiKeyN8n,
      logoUrl: updated.logoUrl ?? null,
      colorPrimario: updated.colorPrimario ?? null,
      colorSecundario: updated.colorSecundario ?? null,
      colorDominante: updated.colorDominante ?? null,
      tema: updated.tema ?? null,
      horasCancelacion: updated.horasCancelacion,
      creadoEn: updated.creadoEn,
      ownerEmail: duena2?.email ?? null,
      ownerNombre: duena2?.nombre ?? null,
      ownerWhatsApp: duena2?.numeroWhatsApp ?? null,
    };
  }
}
