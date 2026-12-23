// Branding (white-label) settings for recipient link pages: form state, dirty
// tracking and the /api/branding calls. SettingsModal owns one instance and
// saves it with the rest of Settings; BrandingSettingsPanel renders it.
import { computed, reactive, ref, type Ref } from 'vue';
import { pushNotification, Notification } from '@45drives/houston-common-ui';
import { clip, fieldChanges, onOff, type ChangeField, type SettingsChange } from '../utils/settingsChanges';

export type BrandingSlot = 'logo_light' | 'logo_dark' | 'favicon' | 'background';

export interface BrandingForm {
    enabled: boolean;
    companyName: string;
    enforcedTheme: string;
    splitLogos: boolean;
    customPrimary: string;
    customSecondary: string;
    supportEmail: string;
    supportUrl: string;
    linkPreviewTitle: string;
    linkPreviewDescription: string;
    colorMode: '' | 'light' | 'dark';
    fontFamily: string;
    cornerStyle: string;
    buttonStyle: string;
    logoSize: string;
    attribution: 'header' | 'footer';
    backgroundColor: string;
    backgroundTexture: boolean;
    textColor: string;
    linkColor: string;
    panelColor: string;
    welcomeTitle: string;
    welcomeMessage: string;
    footerText: string;
    privacyUrl: string;
    termsUrl: string;
    customCss: string;
}

export interface BrandingAsset {
    filename: string | null;
    previewUrl: string | null;
    info: { name?: string; size?: number; width?: number; height?: number } | null;
}

export const DEFAULT_BRANDING: Readonly<BrandingForm> = Object.freeze({
    enabled: false,
    companyName: '',
    enforcedTheme: '',
    splitLogos: false,
    customPrimary: '#D92B2F',
    customSecondary: '#b02428',
    supportEmail: '',
    supportUrl: '',
    linkPreviewTitle: '',
    linkPreviewDescription: '',
    colorMode: '',
    fontFamily: '',
    cornerStyle: '',
    buttonStyle: '',
    logoSize: '',
    attribution: 'header',
    backgroundColor: '',
    backgroundTexture: true,
    textColor: '',
    linkColor: '',
    panelColor: '',
    welcomeTitle: '',
    welcomeMessage: '',
    footerText: '',
    privacyUrl: '',
    termsUrl: '',
    customCss: '',
});

export const BRANDING_SLOTS: Record<BrandingSlot, { label: string; accept: string; maxBytes: number }> = {
    logo_light: { label: 'Logo', accept: 'image/png,image/jpeg,image/svg+xml,image/webp', maxBytes: 2 * 1024 * 1024 },
    logo_dark: { label: 'Dark logo', accept: 'image/png,image/jpeg,image/svg+xml,image/webp', maxBytes: 2 * 1024 * 1024 },
    favicon: { label: 'Favicon', accept: 'image/png,image/svg+xml,image/x-icon,.ico', maxBytes: 512 * 1024 },
    background: { label: 'Background image', accept: 'image/png,image/jpeg,image/webp', maxBytes: 5 * 1024 * 1024 },
};

// Mirrors FONT_PRESETS in houston-broadcaster server/utils/brandingAppearance.js (the server validates the id).
export const BRANDING_FONTS = [
    { id: '', label: 'Default (45Flow)', stack: 'system-ui, -apple-system, Segoe UI, Roboto, Ubuntu, Cantarell, Helvetica, Arial, sans-serif' },
    { id: 'system-ui', label: 'System UI', stack: 'system-ui, sans-serif' },
    { id: 'neo-grotesque', label: 'Neo-grotesque (Helvetica-like)', stack: "Inter, Roboto, 'Helvetica Neue', 'Arial Nova', 'Nimbus Sans', Arial, sans-serif" },
    { id: 'humanist', label: 'Humanist', stack: "Seravek, 'Gill Sans Nova', Ubuntu, Calibri, 'DejaVu Sans', source-sans-pro, sans-serif" },
    { id: 'geometric', label: 'Geometric', stack: "Avenir, Montserrat, Corbel, 'URW Gothic', source-sans-pro, sans-serif" },
    { id: 'rounded', label: 'Rounded', stack: "ui-rounded, 'Hiragino Maru Gothic ProN', Quicksand, Comfortaa, Manjari, 'Arial Rounded MT', 'Arial Rounded MT Bold', Calibri, source-sans-pro, sans-serif" },
    { id: 'serif-transitional', label: 'Serif (transitional)', stack: "Charter, 'Bitstream Charter', 'Sitka Text', Cambria, serif" },
    { id: 'serif-old-style', label: 'Serif (old style)', stack: "'Iowan Old Style', 'Palatino Linotype', 'URW Palladio L', P052, serif" },
    { id: 'monospace', label: 'Monospace', stack: "ui-monospace, 'Cascadia Code', 'Source Code Pro', Menlo, Consolas, 'DejaVu Sans Mono', monospace" },
] as const;

export const MAX_CUSTOM_CSS_CHARS = 50000;

/** Recipient theme choices; ids match the share page theme classes. */
export const BRANDING_THEMES = [
    { id: '', label: 'Recipient\'s choice (no override)', preview: '' },
    { id: 'custom', label: 'Custom (your brand colors)', preview: '' },
    { id: 'theme-studio-grad-logo-flow', label: 'Flow', preview: 'linear-gradient(135deg, #2EA8FF 0%, #7A4DFF 30%, #D02BD6 56%, #F1578A 76%, #FF9A2A 100%)' },
    { id: 'theme-studio-grad-purple-pink-orange', label: 'Party', preview: 'linear-gradient(135deg, #9A24E4 0%, #CF20AE 32%, #F6336E 64%, #FE774F 100%)' },
    { id: 'theme-studio-grad-red-purple-blue', label: 'Prism', preview: 'linear-gradient(135deg, #F43F5E 0%, #8B5CF6 52%, #3B82F6 100%)' },
    { id: 'theme-studio-grad-sunset-laser', label: 'Synthwave', preview: 'linear-gradient(135deg, #FF6A00 0%, #FF2D95 48%, #2CF3E9 100%)' },
    { id: 'theme-studio-grad-neon-studio', label: 'Cyber Pulse', preview: 'linear-gradient(135deg, #14B8A6 0%, #6D28D9 45%, #F43F5E 100%)' },
    { id: 'theme-studio-grad-moon-mist', label: 'Moon Mist', preview: 'linear-gradient(135deg, #7A2CFF 0%, #2EA8FF 52%, #FFE44D 100%)' },
    { id: 'theme-studio-grad-pink-orange', label: 'Flamingo', preview: 'linear-gradient(135deg, #E84393 0%, #F39C12 100%)' },
    { id: 'theme-studio-grad-red-blue-green', label: 'Spectrum', preview: 'linear-gradient(135deg, #EF4444 0%, #3B82F6 50%, #22C55E 100%)' },
    { id: 'theme-studio-grad-red-orange-yellow', label: 'Fire', preview: 'linear-gradient(135deg, #EF4444 0%, #F97316 50%, #EAB308 100%)' },
    { id: 'theme-studio-grad-orange-pink', label: 'Sunset', preview: 'linear-gradient(135deg, #F97316 0%, #EC4899 100%)' },
    { id: 'theme-studio-grad-aurora', label: 'Borealis', preview: 'linear-gradient(135deg, #10B981 0%, #0891B2 50%, #7C3AED 100%)' },
    { id: 'theme-studio-grad-yellow-orange-red', label: 'Solstice', preview: 'linear-gradient(135deg, #EAB308 0%, #F97316 50%, #EF4444 100%)' },
    { id: 'theme-studio-grad-electric-violet', label: 'Ultraviolet', preview: 'linear-gradient(135deg, #7C3AED 0%, #06B6D4 100%)' },
    { id: 'theme-studio-grad-infrared', label: 'Infrared', preview: 'linear-gradient(135deg, #F43F7F 0%, #E11D48 50%, #9F1239 100%)' },
    { id: 'theme-studio-blue-steel', label: 'Blue Steel', preview: 'linear-gradient(135deg, #2C3E5A 0%, #4E6B93 50%, #7A9BC0 100%)' },
    { id: 'theme-studio-slate', label: 'Graphite', preview: 'linear-gradient(135deg, #374151 0%, #5F6E82 50%, #8B9DB3 100%)' },
    { id: 'theme-studio-ocean', label: 'Deep Sea', preview: 'linear-gradient(135deg, #1B3D4F 0%, #3E6D84 50%, #6BA4BE 100%)' },
    { id: 'theme-studio-grad-chrome', label: 'Titanium', preview: 'linear-gradient(135deg, #64748B 0%, #94A3B8 50%, #475569 100%)' },
    { id: 'theme-studio-grad-enterprise', label: 'Enterprise', preview: 'linear-gradient(135deg, #8B1A1E 0%, #D92B2F 50%, #FF6B6B 100%)' },
    { id: 'theme-studio-grad-homelab', label: 'Homelab', preview: 'linear-gradient(135deg, #1E3A8A 0%, #2563EB 50%, #60A5FA 100%)' },
    { id: 'theme-studio-grad-professional', label: 'Professional', preview: 'linear-gradient(135deg, #2D6A1E 0%, #65A443 50%, #A8E063 100%)' },
    { id: 'theme-studio', label: 'Studio', preview: 'linear-gradient(135deg, #3D2D78 0%, #6557A5 50%, #9B8ADB 100%)' },
];

const choice = (options: Record<string, string>) => (value: unknown) => options[String(value ?? '')] ?? brandText(value);
const brandText = (value: unknown) => (typeof value === 'string' && value.trim() ? clip(value.trim()) : 'Default');
const BRANDING_FIELDS: Record<keyof BrandingForm, ChangeField> = {
    enabled: { label: 'Custom branding', format: onOff },
    companyName: { label: 'Company name', format: brandText },
    enforcedTheme: { label: 'Recipient theme', format: (id: string) => BRANDING_THEMES.find(t => t.id === id)?.label || brandText(id) },
    splitLogos: { label: 'Separate logo for dark backgrounds', format: onOff },
    customPrimary: { label: 'Primary brand color', format: brandText },
    customSecondary: { label: 'Secondary brand color', format: brandText },
    supportEmail: { label: 'Support email', format: brandText },
    supportUrl: { label: 'Support URL', format: brandText },
    linkPreviewTitle: { label: 'Link preview title', format: brandText },
    linkPreviewDescription: { label: 'Link preview description', format: brandText },
    colorMode: { label: 'Light or dark mode', format: choice({ '': "Recipient's choice", light: 'Always light', dark: 'Always dark' }) },
    fontFamily: { label: 'Font', format: (id: string) => BRANDING_FONTS.find(f => f.id === id)?.label || brandText(id) },
    cornerStyle: { label: 'Corners', format: choice({ '': 'Rounded', subtle: 'Subtle', sharp: 'Square', pill: 'Extra round' }) },
    buttonStyle: { label: 'Buttons', format: choice({ '': 'Gradient', solid: 'Solid' }) },
    logoSize: { label: 'Logo size', format: choice({ small: 'Small', '': 'Medium', large: 'Large', xlarge: 'Extra large' }) },
    attribution: { label: '45Flow credit', format: choice({ header: 'Header', footer: 'Footer only' }) },
    backgroundColor: { label: 'Background color', format: brandText },
    backgroundTexture: { label: 'Background texture', format: onOff },
    textColor: { label: 'Text color', format: brandText },
    linkColor: { label: 'Link color', format: brandText },
    panelColor: { label: 'Panel color', format: brandText },
    welcomeTitle: { label: 'Welcome title', format: brandText },
    welcomeMessage: { label: 'Welcome message', format: brandText },
    footerText: { label: 'Footer text', format: brandText },
    privacyUrl: { label: 'Privacy policy URL', format: brandText },
    termsUrl: { label: 'Terms of use URL', format: brandText },
    customCss: { label: 'Custom CSS', format: (css: string) => (css.trim() ? `${css.length.toLocaleString()} characters` : 'None') },
};
const BRANDING_KEYS = Object.keys(BRANDING_FIELDS) as (keyof BrandingForm)[];

/** Field-by-field edits between a saved branding snapshot and the current form. */
export function brandingChanges(savedJson: string, form: BrandingForm): SettingsChange[] {
    const before = JSON.parse(savedJson);
    return fieldChanges(BRANDING_KEYS.map(k => before[k]), BRANDING_KEYS.map(k => form[k]), BRANDING_KEYS.map(k => BRANDING_FIELDS[k]));
}

function luminance(hex: string): number | null {
    const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
    if (!m) return null;
    const [r, g, b] = [m[1], m[2], m[3]].map((h) => {
        const c = parseInt(h, 16) / 255;
        return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two #rrggbb colors; 1 when either is not a full hex color. */
export function contrastRatio(a: string, b: string): number {
    const la = luminance(a);
    const lb = luminance(b);
    if (la === null || lb === null) return 1;
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

const HEX_RE = /^#[0-9a-fA-F]{6}$/;
const COLOR_FIELDS = ['customPrimary', 'customSecondary', 'backgroundColor', 'textColor', 'linkColor', 'panelColor'] as const;
const URL_FIELDS = ['privacyUrl', 'termsUrl'] as const;

function pick(data: any): BrandingForm {
    const out = { ...DEFAULT_BRANDING } as BrandingForm;
    for (const key of Object.keys(DEFAULT_BRANDING) as (keyof BrandingForm)[]) {
        const v = data?.[key];
        if (v === undefined || v === null) continue;
        if (typeof DEFAULT_BRANDING[key] === 'boolean') (out as any)[key] = !!v;
        else if (typeof v === 'string') (out as any)[key] = v;
    }
    // Empty stored brand colors keep the editable defaults (matches the old behavior).
    if (!out.customPrimary) out.customPrimary = DEFAULT_BRANDING.customPrimary;
    if (!out.customSecondary) out.customSecondary = DEFAULT_BRANDING.customSecondary;
    return out;
}

function emptyAsset(): BrandingAsset {
    return { filename: null, previewUrl: null, info: null };
}

async function imageDimensions(file: File): Promise<{ width: number; height: number }> {
    return new Promise((resolve, reject) => {
        const img = new Image();
        const url = URL.createObjectURL(file);
        img.onload = () => { URL.revokeObjectURL(url); resolve({ width: img.width, height: img.height }); };
        img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Failed to load image')); };
        img.src = url;
    });
}

export interface BrandingSettingsDeps {
    apiFetch: (url: string, init?: any) => Promise<any>;
    baseUrl: Ref<string | null | undefined>;
    isPremiumActive: Ref<boolean>;
    /** Keeps the desktop palette's "Custom" theme in step with the saved brand colors. */
    onSaved?: (form: BrandingForm) => void;
}

export function useBrandingSettings({ apiFetch, baseUrl, isPremiumActive, onSaved }: BrandingSettingsDeps) {
    const form = reactive<BrandingForm>({ ...DEFAULT_BRANDING });
    const assets = reactive<Record<BrandingSlot, BrandingAsset>>({
        logo_light: emptyAsset(), logo_dark: emptyAsset(), favicon: emptyAsset(), background: emptyAsset(),
    });
    const busy = ref(false);
    const error = ref<string | null>(null);
    const errorCode = ref<string | null>(null);
    const saved = ref<string | null>(null);

    const snapshot = () => JSON.stringify(form);
    const dirty = computed(() => isPremiumActive.value && saved.value !== null && snapshot() !== saved.value);
    const changes = computed(() => (dirty.value && saved.value ? brandingChanges(saved.value, form) : []));

    /** First problem the admin can fix before saving, or null. */
    const validationError = computed(() => {
        if (!form.enabled) return null;
        for (const key of COLOR_FIELDS) {
            if (form[key] && !HEX_RE.test(form[key])) return `Branding: ${key.replace(/([A-Z])/g, ' $1').toLowerCase()} must be a hex color like #1A2B3C.`;
        }
        for (const key of URL_FIELDS) {
            if (form[key] && !/^https?:\/\/\S+$/i.test(form[key])) return `Branding: ${key.replace(/([A-Z])/g, ' $1').toLowerCase()} must start with https://.`;
        }
        if (form.customCss.length > MAX_CUSTOM_CSS_CHARS) return `Branding: custom CSS is over ${MAX_CUSTOM_CSS_CHARS.toLocaleString()} characters.`;
        return null;
    });

    function assetUrl(filename: string | null) {
        return filename && baseUrl.value ? `${baseUrl.value}/branding/logos/${encodeURIComponent(filename)}` : null;
    }

    function setAsset(slot: BrandingSlot, next: Partial<BrandingAsset>) {
        const cur = assets[slot];
        if (next.previewUrl !== undefined && cur.previewUrl?.startsWith('blob:') && cur.previewUrl !== next.previewUrl) {
            URL.revokeObjectURL(cur.previewUrl);
        }
        Object.assign(cur, next);
    }

    async function load() {
        try {
            const data = await apiFetch('/api/branding');
            Object.assign(form, pick(data));
            const stored: Record<BrandingSlot, string | null> = {
                logo_light: data?.logoLight || null,
                logo_dark: data?.logoDark || null,
                favicon: data?.favicon || null,
                background: data?.backgroundImage || null,
            };
            for (const slot of Object.keys(stored) as BrandingSlot[]) {
                setAsset(slot, { filename: stored[slot], previewUrl: assetUrl(stored[slot]), info: null });
            }
            saved.value = snapshot();
            onSaved?.(form);
        } catch {
            // Non-critical: the section stays at defaults and isn't marked dirty.
        }
    }

    async function save() {
        error.value = null;
        errorCode.value = null;
        busy.value = true;
        try {
            await apiFetch('/api/branding', { method: 'POST', body: JSON.stringify(form) });
            saved.value = snapshot();
            onSaved?.(form);
            pushNotification(new Notification('Branding Saved', 'White-label branding settings updated.', 'success', 5000));
        } catch (e: any) {
            error.value = e?.message || 'Failed to save branding settings.';
            errorCode.value = e?.code || null;
        } finally {
            busy.value = false;
        }
    }

    async function upload(slot: BrandingSlot, file: File) {
        error.value = null;
        const spec = BRANDING_SLOTS[slot];
        if (file.size > spec.maxBytes) {
            error.value = `${spec.label} must be ${Math.round(spec.maxBytes / 1024)} KB or smaller.`;
            return;
        }
        busy.value = true;
        const previous = { ...assets[slot] };
        try {
            let dims = { width: 0, height: 0 };
            try { dims = await imageDimensions(file); } catch { /* ICO and some SVGs have no readable size */ }
            setAsset(slot, {
                filename: '__uploading__',
                previewUrl: URL.createObjectURL(file),
                info: { name: file.name, size: file.size, ...dims },
            });
            const body = new FormData();
            body.append('logo', file);
            const result = await apiFetch(`/api/branding/logo/${slot}`, { method: 'POST', body });
            setAsset(slot, { filename: result?.filename || slot });
            pushNotification(new Notification(`${spec.label} Uploaded`, `${spec.label} has been updated.`, 'success', 4000));
        } catch (e: any) {
            error.value = e?.message || `${spec.label} upload failed.`;
            setAsset(slot, previous);
        } finally {
            busy.value = false;
        }
    }

    async function remove(slot: BrandingSlot) {
        busy.value = true;
        try {
            await apiFetch(`/api/branding/logo/${slot}`, { method: 'DELETE' });
            setAsset(slot, emptyAsset());
        } catch (e: any) {
            error.value = e?.message || `Failed to remove ${BRANDING_SLOTS[slot].label.toLowerCase()}.`;
        } finally {
            busy.value = false;
        }
    }

    async function clearAll() {
        error.value = null;
        busy.value = true;
        try {
            for (const slot of Object.keys(assets) as BrandingSlot[]) {
                if (assets[slot].filename) await remove(slot);
            }
            Object.assign(form, DEFAULT_BRANDING);
            await save();
            if (!error.value) {
                pushNotification(new Notification('Branding Cleared', 'All custom branding has been reset to defaults.', 'success', 5000));
            }
        } finally {
            busy.value = false;
        }
    }

    return { form, assets, busy, error, errorCode, dirty, changes, validationError, load, save, upload, remove, clearAll };
}

export type BrandingSettings = ReturnType<typeof useBrandingSettings>;
