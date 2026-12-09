import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  CircularProgress,
  Divider,
  MenuItem,
  TextField,
  Typography,
} from '@mui/material';
import { Rol } from '@pos-final/types';
import api from '../services/api.js';
import { useThemeMode } from '../context/ThemeContext.js';
import { extractApiErrorMessage } from '../utils/apiErrors.js';

interface SalonSettings {
  id: number;
  nombre: string;
  numeroWhatsApp: string;
  logoUrl: string | null;
  colorPrimario: string | null;
  colorSecundario: string | null;
  colorDominante: string | null;
  tema: string | null;
  horasCancelacion: number;
}

interface Me {
  id: number;
  nombre: string;
  email: string;
  rol: number;
  salonId: number;
  salon: SalonSettings | null;
}

interface SalonForm {
  nombre: string;
  numeroWhatsApp: string;
  logoUrl: string;
  colorPrimario: string;
  colorSecundario: string;
  colorDominante: string;
  tema: string;
  horasCancelacion: string;
}

const DEFAULT_PRIMARY = '#D4A853';
const DEFAULT_SECONDARY = '#E8C879';
const DEFAULT_DOMINANT = '#F7F1E6';
const DEFAULT_DOMINANT_DARK = '#111114';
const HEX = /^#[0-9a-fA-F]{6}$/;

interface ColorPalette {
  name: string;
  dominant: string;
  secondary: string;
  accent: string;
}

/**
 * 60-30-10 palettes: dominant backdrop, secondary surfaces, accent actions.
 * Applying one also switches the preview theme to match the dominant tone.
 */
const PALETTES: ColorPalette[] = [
  { name: 'Dorado clásico', dominant: '#F7F1E6', secondary: '#D8C3A5', accent: '#A87B1F' },
  { name: 'Rosa nude', dominant: '#F8EEEC', secondary: '#E7C9C4', accent: '#B76E79' },
  { name: 'Lavanda', dominant: '#F2EEF9', secondary: '#D8CDE8', accent: '#7E5AA6' },
  { name: 'Verde salvia', dominant: '#EEF3EE', secondary: '#C8D5C3', accent: '#4F7A5E' },
  { name: 'Terracota', dominant: '#F7EDE6', secondary: '#E0BFA9', accent: '#B45F3C' },
  { name: 'Champagne', dominant: '#FBF6EC', secondary: '#EADFCB', accent: '#A67C52' },
  { name: 'Noche dorada', dominant: '#111114', secondary: '#2A2A33', accent: '#D4A853' },
  { name: 'Azul medianoche', dominant: '#101625', secondary: '#2A3550', accent: '#7AA2F7' },
];

function isDarkColor(hex: string): boolean {
  if (!HEX.test(hex)) return true;
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 < 0.5;
}

function previewText(hex: string): string {
  return isDarkColor(hex) ? '#FFFFFF' : '#1A1A2E';
}

const emptySalonForm: SalonForm = {
  nombre: '',
  numeroWhatsApp: '',
  logoUrl: '',
  colorPrimario: DEFAULT_PRIMARY,
  colorSecundario: DEFAULT_SECONDARY,
  colorDominante: DEFAULT_DOMINANT_DARK,
  tema: 'oscuro',
  horasCancelacion: '24',
};

/**
 * Dashboard settings. Two independent concerns:
 *  - Salon branding/business data (owner/admin only; plan and status remain
 *    superadmin-only).
 *  - The signed-in user's password (any role).
 */
const SettingsPage: React.FC = () => {
  const navigate = useNavigate();
  const { setBranding, setColorMode } = useThemeMode();

  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [salonForm, setSalonForm] = useState<SalonForm>(emptySalonForm);
  const [savingSalon, setSavingSalon] = useState(false);
  const [salonMessage, setSalonMessage] = useState<string | null>(null);
  const [salonError, setSalonError] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordMessage, setPasswordMessage] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const canEditSalon = useMemo(
    () =>
      !!me &&
      [Rol.SUPERADMIN, Rol.DUEÑA, Rol.ADMINISTRADOR].includes(me.rol as Rol),
    [me],
  );

  useEffect(() => {
    api
      .get('/auth/me')
      .then(({ data }: { data: Me }) => {
        setMe(data);
        if (data.salon) {
          setSalonForm({
            nombre: data.salon.nombre,
            numeroWhatsApp: data.salon.numeroWhatsApp,
            logoUrl: data.salon.logoUrl ?? '',
            colorPrimario: data.salon.colorPrimario ?? DEFAULT_PRIMARY,
            colorSecundario: data.salon.colorSecundario ?? DEFAULT_SECONDARY,
            colorDominante:
              data.salon.colorDominante ??
              (data.salon.tema === 'claro' ? DEFAULT_DOMINANT : DEFAULT_DOMINANT_DARK),
            tema: data.salon.tema ?? 'oscuro',
            horasCancelacion: String(data.salon.horasCancelacion ?? 24),
          });
        }
      })
      .catch(() => setLoadError('No se pudo cargar tu perfil. Volvé a iniciar sesión.'))
      .finally(() => setLoading(false));
  }, []);

  const updateSalonField = <K extends keyof SalonForm>(key: K, value: SalonForm[K]) => {
    setSalonForm((prev) => ({ ...prev, [key]: value }));
  };

  const applyPalette = (palette: ColorPalette) => {
    const dark = isDarkColor(palette.dominant);
    setSalonForm((prev) => ({
      ...prev,
      colorDominante: palette.dominant,
      colorSecundario: palette.secondary,
      colorPrimario: palette.accent,
      tema: dark ? 'oscuro' : 'claro',
    }));
    setColorMode(dark ? 'dark' : 'light');
  };

  const colorFields: Array<{
    key: 'colorDominante' | 'colorSecundario' | 'colorPrimario';
    label: string;
    aria: string;
    fallback: string;
    hint: string;
  }> = [
    {
      key: 'colorDominante',
      label: 'Fondo · 60%',
      aria: 'Color dominante (60%)',
      fallback: salonForm.tema === 'claro' ? DEFAULT_DOMINANT : DEFAULT_DOMINANT_DARK,
      hint: 'Base de la página',
    },
    {
      key: 'colorSecundario',
      label: 'Secundario · 30%',
      aria: 'Color secundario (30%)',
      fallback: DEFAULT_SECONDARY,
      hint: 'Superficies y detalles',
    },
    {
      key: 'colorPrimario',
      label: 'Acento · 10%',
      aria: 'Color de acento (10%)',
      fallback: DEFAULT_PRIMARY,
      hint: 'Botones y resaltados',
    },
  ];

  const preview = {
    dominant: HEX.test(salonForm.colorDominante)
      ? salonForm.colorDominante
      : salonForm.tema === 'claro'
        ? DEFAULT_DOMINANT
        : DEFAULT_DOMINANT_DARK,
    secondary: HEX.test(salonForm.colorSecundario) ? salonForm.colorSecundario : DEFAULT_SECONDARY,
    accent: HEX.test(salonForm.colorPrimario) ? salonForm.colorPrimario : DEFAULT_PRIMARY,
  };

  const saveSalon = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!me?.salon || !canEditSalon) return;
    setSalonError(null);
    setSalonMessage(null);

    if (
      !HEX.test(salonForm.colorPrimario) ||
      !HEX.test(salonForm.colorSecundario) ||
      !HEX.test(salonForm.colorDominante)
    ) {
      setSalonError('Los colores deben ser hex válidos, por ejemplo #A87B1F.');
      return;
    }
    if (!/^\d{10,20}$/.test(salonForm.numeroWhatsApp)) {
      setSalonError('El WhatsApp debe tener entre 10 y 20 dígitos.');
      return;
    }

    setSavingSalon(true);
    try {
      const payload = {
        nombre: salonForm.nombre.trim(),
        numeroWhatsApp: salonForm.numeroWhatsApp,
        logoUrl: salonForm.logoUrl.trim() || null,
        colorPrimario: salonForm.colorPrimario,
        colorSecundario: salonForm.colorSecundario,
        colorDominante: salonForm.colorDominante,
        tema: salonForm.tema || null,
        horasCancelacion: Number(salonForm.horasCancelacion),
      };
      const { data } = await api.put(`/salones/${me.salon.id}/configuracion`, payload);

      // Apply immediately to the running theme, then let the shell refetch
      // /auth/me so the sidebar name/logo also update.
      setBranding({
        colorPrimario: data.colorPrimario ?? null,
        colorSecundario: data.colorSecundario ?? null,
        colorDominante: data.colorDominante ?? null,
      });
      window.dispatchEvent(new Event('salon-updated'));
      setSalonMessage('Cambios guardados.');
    } catch (error) {
      setSalonError(extractApiErrorMessage(error, 'No se pudieron guardar los cambios.'));
    } finally {
      setSavingSalon(false);
    }
  };

  const savePassword = async (event: React.FormEvent) => {
    event.preventDefault();
    setPasswordError(null);
    setPasswordMessage(null);

    if (newPassword.length < 10) {
      setPasswordError('La nueva contraseña debe tener al menos 10 caracteres.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('La nueva contraseña y la confirmación no coinciden.');
      return;
    }

    setSavingPassword(true);
    try {
      await api.put('/auth/password', { currentPassword, newPassword });
      setPasswordMessage('Contraseña actualizada. Cerrando sesión para que inicies de nuevo…');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      window.setTimeout(() => {
        localStorage.removeItem('accessToken');
        localStorage.removeItem('refreshToken');
        localStorage.removeItem('xSalonId');
        navigate('/login', { replace: true });
      }, 1600);
    } catch (error) {
      setPasswordError(extractApiErrorMessage(error, 'No se pudo cambiar la contraseña.'));
    } finally {
      setSavingPassword(false);
    }
  };

  if (loading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
        <CircularProgress />
      </Box>
    );
  }

  if (loadError) {
    return <Alert severity="error">{loadError}</Alert>;
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, maxWidth: 980 }}>
      {canEditSalon && me?.salon && (
        <Card component="form" onSubmit={saveSalon}>
          <CardContent sx={{ p: { xs: 2, md: 3 } }}>
            <Typography variant="h4" sx={{ fontWeight: 700, mb: 0.5 }}>
              Marca del salón
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2.5 }}>
              El nombre, el logo y los colores se aplican al dashboard, al menú y al recibo.
            </Typography>

            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' },
                gap: 2,
              }}
            >
              <TextField
                label="Nombre del salón"
                value={salonForm.nombre}
                onChange={(e) => updateSalonField('nombre', e.target.value)}
                required
                fullWidth
              />
              <TextField
                label="WhatsApp del salón"
                value={salonForm.numeroWhatsApp}
                onChange={(e) =>
                  updateSalonField('numeroWhatsApp', e.target.value.replace(/\D/g, ''))
                }
                helperText="Solo dígitos, 10 a 20. Ej: 573001234567"
                required
                fullWidth
              />
              <TextField
                label="URL del logo"
                value={salonForm.logoUrl}
                onChange={(e) => updateSalonField('logoUrl', e.target.value)}
                placeholder="https://…/logo.png"
                helperText="Opcional. Se muestra en el menú y en el recibo."
                fullWidth
                sx={{ gridColumn: { md: '1 / -1' } }}
              />
            </Box>

            <Divider sx={{ my: 2.5 }} />

            <Typography variant="h4" sx={{ fontWeight: 600, mb: 0.5 }}>
              Colores · regla 60 · 30 · 10
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
              El 60% es el fondo, el 30% las superficies y el 10% los botones y acentos.
              Elegí una paleta de ejemplo o ajustá los tres colores a mano.
            </Typography>

            <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 1 }}>
              Paletas sugeridas
            </Typography>
            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', md: 'repeat(4, 1fr)' },
                gap: 1.25,
              }}
            >
              {PALETTES.map((palette) => {
                const selected =
                  salonForm.colorDominante.toLowerCase() === palette.dominant.toLowerCase() &&
                  salonForm.colorSecundario.toLowerCase() === palette.secondary.toLowerCase() &&
                  salonForm.colorPrimario.toLowerCase() === palette.accent.toLowerCase();
                return (
                  <Box
                    key={palette.name}
                    component="button"
                    type="button"
                    aria-label={`Usar paleta ${palette.name}`}
                    onClick={() => applyPalette(palette)}
                    sx={{
                      p: 0,
                      textAlign: 'left',
                      cursor: 'pointer',
                      bgcolor: 'background.paper',
                      color: 'text.primary',
                      border: '2px solid',
                      borderColor: selected ? 'primary.main' : 'divider',
                      borderRadius: 2,
                      overflow: 'hidden',
                      font: 'inherit',
                      transition: 'transform 0.15s, box-shadow 0.15s',
                      '&:hover': { transform: 'translateY(-2px)', boxShadow: 3 },
                    }}
                  >
                    <Box sx={{ display: 'flex', height: 52 }} aria-hidden="true">
                      <Box sx={{ width: '60%', bgcolor: palette.dominant }} />
                      <Box sx={{ width: '30%', bgcolor: palette.secondary }} />
                      <Box sx={{ width: '10%', bgcolor: palette.accent }} />
                    </Box>
                    <Box sx={{ p: 1.25 }}>
                      <Typography variant="body2" sx={{ fontWeight: 700 }}>
                        {palette.name}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        60% · 30% · 10%
                      </Typography>
                    </Box>
                  </Box>
                );
              })}
            </Box>

            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr 1fr' },
                gap: 2,
                alignItems: 'center',
                mt: 2,
              }}
            >
              {colorFields.map((field) => (
                <Box key={field.key} sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                  <Box
                    component="input"
                    type="color"
                    aria-label={field.aria}
                    value={HEX.test(salonForm[field.key]) ? salonForm[field.key] : field.fallback}
                    onChange={(e) => updateSalonField(field.key, e.target.value)}
                    sx={{
                      width: 48,
                      height: 44,
                      p: 0,
                      border: '1px solid',
                      borderColor: 'divider',
                      borderRadius: 1.5,
                      bgcolor: 'transparent',
                      cursor: 'pointer',
                      flexShrink: 0,
                    }}
                  />
                  <TextField
                    label={field.label}
                    value={salonForm[field.key]}
                    onChange={(e) => updateSalonField(field.key, e.target.value)}
                    size="small"
                    helperText={field.hint}
                    fullWidth
                  />
                </Box>
              ))}
            </Box>

            <Box
              sx={{
                mt: 2,
                display: 'grid',
                gridTemplateColumns: { xs: '1fr', sm: '220px minmax(0, 280px)' },
                gap: 2,
                alignItems: 'start',
              }}
            >
              <TextField
                select
                label="Tema por defecto"
                value={salonForm.tema}
                onChange={(e) => {
                  const next = e.target.value;
                  updateSalonField('tema', next);
                  setColorMode(next === 'claro' ? 'light' : 'dark');
                }}
                size="small"
                fullWidth
              >
                <MenuItem value="oscuro">Oscuro</MenuItem>
                <MenuItem value="claro">Claro</MenuItem>
              </TextField>

              <TextField
                label="Horas mínimas para cancelar"
                type="number"
                value={salonForm.horasCancelacion}
                onChange={(e) => updateSalonField('horasCancelacion', e.target.value)}
                slotProps={{ htmlInput: { min: 0, max: 720 } }}
                helperText="Se usa para avisar a la clienta hasta cuándo puede cancelar."
                size="small"
                fullWidth
              />
            </Box>

            <Box
              sx={{
                mt: 2.5,
                borderRadius: 2,
                overflow: 'hidden',
                border: '1px solid',
                borderColor: 'divider',
              }}
            >
              <Box
                sx={{
                  bgcolor: preview.dominant,
                  color: previewText(preview.dominant),
                  p: 2.5,
                }}
              >
                <Typography
                  variant="overline"
                  sx={{ opacity: 0.75, letterSpacing: '0.08em' }}
                >
                  Vista previa · 60% fondo
                </Typography>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mt: 1, flexWrap: 'wrap' }}>
                  <Box
                    sx={{
                      width: 48,
                      height: 48,
                      borderRadius: 2,
                      bgcolor: preview.accent,
                      color: previewText(preview.accent),
                      display: 'grid',
                      placeItems: 'center',
                      fontWeight: 700,
                      overflow: 'hidden',
                      flexShrink: 0,
                    }}
                  >
                    {salonForm.logoUrl ? (
                      <Box
                        component="img"
                        src={salonForm.logoUrl}
                        alt=""
                        sx={{ width: '100%', height: '100%', objectFit: 'contain' }}
                      />
                    ) : (
                      (salonForm.nombre || 'S').charAt(0).toUpperCase()
                    )}
                  </Box>
                  <Box sx={{ minWidth: 0 }}>
                    <Typography sx={{ fontWeight: 700 }}>
                      {salonForm.nombre || 'Tu salón'}
                    </Typography>
                    <Typography variant="caption" sx={{ opacity: 0.75 }}>
                      10% acento · 30% superficie
                    </Typography>
                  </Box>
                  <Box sx={{ ml: 'auto', display: 'flex', gap: 1, alignItems: 'center' }}>
                    <Box
                      sx={{
                        px: 1.5,
                        py: 1,
                        borderRadius: 1.5,
                        bgcolor: preview.secondary,
                        color: previewText(preview.secondary),
                        fontWeight: 700,
                        fontSize: '0.75rem',
                      }}
                    >
                      30%
                    </Box>
                    <Box
                      sx={{
                        px: 2,
                        py: 1,
                        borderRadius: 1.5,
                        bgcolor: preview.accent,
                        color: previewText(preview.accent),
                        fontWeight: 700,
                        fontSize: '0.75rem',
                      }}
                    >
                      Reservar
                    </Box>
                  </Box>
                </Box>
              </Box>
            </Box>

            {salonError && (
              <Alert severity="error" sx={{ mt: 2 }} role="alert">
                {salonError}
              </Alert>
            )}
            {salonMessage && (
              <Alert severity="success" sx={{ mt: 2 }} role="status">
                {salonMessage}
              </Alert>
            )}

            <Box sx={{ mt: 2.5, display: 'flex', justifyContent: 'flex-end' }}>
              <Button type="submit" variant="contained" disabled={savingSalon}>
                {savingSalon ? 'Guardando…' : 'Guardar cambios'}
              </Button>
            </Box>
          </CardContent>
        </Card>
      )}

      <Card component="form" onSubmit={savePassword}>
        <CardContent sx={{ p: { xs: 2, md: 3 } }}>
          <Typography variant="h4" sx={{ fontWeight: 700, mb: 0.5 }}>
            Mi cuenta
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2.5 }}>
            {me?.nombre} · {me?.email}
          </Typography>

          {!canEditSalon && (
            <Alert severity="info" sx={{ mb: 2 }}>
              Solo la dueña o un administrador pueden cambiar la marca del salón.
            </Alert>
          )}

          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: { xs: '1fr', md: '1fr 1fr 1fr' },
              gap: 2,
            }}
          >
            <TextField
              label="Contraseña actual"
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              autoComplete="current-password"
              required
              fullWidth
            />
            <TextField
              label="Nueva contraseña"
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              autoComplete="new-password"
              helperText="Mínimo 10 caracteres"
              required
              fullWidth
            />
            <TextField
              label="Confirmar nueva contraseña"
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              autoComplete="new-password"
              required
              fullWidth
            />
          </Box>

          {passwordError && (
            <Alert severity="error" sx={{ mt: 2 }} role="alert">
              {passwordError}
            </Alert>
          )}
          {passwordMessage && (
            <Alert severity="success" sx={{ mt: 2 }} role="status">
              {passwordMessage}
            </Alert>
          )}

          <Box sx={{ mt: 2.5, display: 'flex', justifyContent: 'flex-end' }}>
            <Button type="submit" variant="outlined" disabled={savingPassword}>
              {savingPassword ? 'Actualizando…' : 'Cambiar contraseña'}
            </Button>
          </Box>
        </CardContent>
      </Card>
    </Box>
  );
};

export default SettingsPage;
