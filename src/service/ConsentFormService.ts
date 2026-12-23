import { randomBytes } from 'crypto';
import * as fs from 'fs';
import { AppDataSource } from '../config/database';
import { appCache, CACHE_KEYS } from '../config/cache';
import { AppError } from '../error/AppError';
import { ChildConsentForm } from '../model/ChildConsentForm';
import { Player } from '../model/Player';
import { Parent } from '../model/Parent';
import { AgeCalculator } from '../utils/AgeCalculator';

export const DEFAULT_CONSENT_STATEMENT =
    'I consent to my child taking part in the sport development training. My child and I agree to adhere to the code of conduct as set out by the management and also understand that injuries might occur during training and matches. A photographer/video operator may be present to take images which the sport development may use globally for promotional purposes. I give permission for my child to be photographed/filmed. (Yes / No)';

export interface GenerateConsentFormOptions {
    mediaConsent?: boolean | string | null;
}

export interface ConsentFormListQuery {
    search?: string;
    centreId?: number;
    page?: number;
    size?: number;
}

export interface ConsentFormDetailDto {
    id: number;
    referenceNumber: string;
    generatedAt: string;
    child: {
        id: number;
        playerId: string;
        accountId: string | null;
        firstName: string;
        middleName: string;
        lastName: string;
        fullName: string;
        dateOfBirth: string;
        age: string;
        registrationDate: string;
        email: string;
        phone: string;
        address: string;
        stateOfOrigin: string;
        country: string;
        healthy: boolean;
        healthConcernDescription: string;
        passportUrl: string | null;
        centre: {
            id: number;
            code: string;
            name: string;
            address: string;
            phone: string;
        } | null;
        profile: {
            category: string;
            position: string | null;
            dominantFoot: string;
            heightCm: number;
            weightKg: number;
        } | null;
    };
    parent: {
        id: number;
        title: string;
        firstName: string;
        lastName: string;
        fullName: string;
        relationship: string;
        phone: string;
        email: string;
        address: string;
        occupation: string;
        username: string;
    };
    consent: {
        statement: string;
        mediaConsent: boolean | null;
    };
    signatureSection: {
        parentFullName: string;
        parentSignatureLabel: string;
        dateLabel: string;
        officialSignatureLabel: string;
        officialDateLabel: string;
    };
}

export interface ConsentFormSummaryDto {
    id: number;
    referenceNumber: string;
    generatedAt: string;
    playerDbId: number;
    playerId: string;
    childFullName: string;
    dateOfBirth: string;
    centreId: number | null;
    centreCode: string | null;
    centreName: string | null;
    parentId: number;
    parentFullName: string;
    parentPhone: string;
    mediaConsent: boolean | null;
    printUrl: string;
}

export const parseOptionalMediaConsent = (raw: boolean | string | null | undefined): boolean | null => {
    if (raw === undefined || raw === null) return null;
    if (typeof raw === 'boolean') return raw;
    const normalized = String(raw).trim().toLowerCase();
    if (!normalized) return null;
    if (normalized === 'true' || normalized === 'yes' || normalized === '1') return true;
    if (normalized === 'false' || normalized === 'no' || normalized === '0') return false;
    throw new AppError("Invalid mediaConsent value. Expected true/false or yes/no.", 400, 'Bad Request');
};

export const escapeHtml = (value: string | number | null | undefined): string => {
    if (value === null || value === undefined) return '';
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
};

const isSafeImageUrl = (url?: string | null): boolean => {
    if (!url) return false;
    const trimmed = url.trim().toLowerCase();
    return trimmed.startsWith('https://') || trimmed.startsWith('http://') || trimmed.startsWith('data:image/');
};

const formatDisplayDate = (dateInput?: string | Date | null): string => {
    if (!dateInput) return '—';
    const parsed = new Date(dateInput);
    if (isNaN(parsed.getTime())) return String(dateInput);
    return parsed.toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'long',
        year: 'numeric'
    });
};

const loadAcademyLogoBase64 = (): string => {
    let logoBase64 = appCache.get<string>(CACHE_KEYS.BASE64_LOGO) || '';
    if (!logoBase64) {
        try {
            const candidatePaths = [
                '/home/fowobi/Pictures/pfa_logo.jpeg',
                '/home/fowobi/Downloads/pfa_logo.jpeg'
            ];
            for (const logoPath of candidatePaths) {
                if (fs.existsSync(logoPath)) {
                    const logoBuffer = fs.readFileSync(logoPath);
                    logoBase64 = `data:image/jpeg;base64,${logoBuffer.toString('base64')}`;
                    appCache.set(CACHE_KEYS.BASE64_LOGO, logoBase64);
                    break;
                }
            }
        } catch (err) {
            console.error('Failed to read academy logo image for consent form:', err);
        }
    }
    return logoBase64;
};

export const renderPrintableConsentFormHtml = (form: ConsentFormDetailDto, logoBase64: string = ''): string => {
    const child = form.child;
    const parent = form.parent;
    const centre = child.centre;

    const safePassportImg = isSafeImageUrl(child.passportUrl)
        ? `<img src="${escapeHtml(child.passportUrl)}" class="passport-photo" alt="Child Passport Photo">`
        : `<div class="passport-placeholder">Passport<br>Photo</div>`;

    const yesBox = form.consent.mediaConsent === true ? '&#9745;' : '&#9744;';
    const noBox = form.consent.mediaConsent === false ? '&#9745;' : '&#9744;';

    const healthSummary = child.healthy
        ? 'Healthy — No declared medical concerns'
        : `Medical concern declared: ${child.healthConcernDescription || 'Details not provided'}`;

    const profileSummaryParts: string[] = [];
    if (child.profile?.category) profileSummaryParts.push(`Category: ${child.profile.category}`);
    if (child.profile?.dominantFoot) profileSummaryParts.push(`Foot: ${child.profile.dominantFoot}`);
    if (child.profile?.position) profileSummaryParts.push(`Position: ${child.profile.position}`);
    const profileSummary = profileSummaryParts.length > 0 ? profileSummaryParts.join(' • ') : '—';

    const childAddress = child.address || parent.address || '—';
    const originParts = [child.stateOfOrigin, child.country].filter((part) => Boolean(part && part.trim()));
    const originSummary = originParts.length > 0 ? originParts.join(', ') : '—';

    return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <title>Parental Consent Form - ${escapeHtml(child.fullName)} - Pioneers Football Academy</title>
    <style>
        @import url('https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;500;600;700&display=swap');

        @page {
            size: A4;
            margin: 12mm;
        }

        * {
            box-sizing: border-box;
        }

        body {
            font-family: 'Outfit', Arial, sans-serif;
            background-color: #f7fafc;
            margin: 0;
            padding: 28px 16px;
            color: #1a202c;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
        }

        .no-print-bar {
            max-width: 820px;
            margin: 0 auto 18px auto;
            display: flex;
            justify-content: space-between;
            align-items: center;
        }

        .btn {
            padding: 10px 20px;
            font-size: 14px;
            font-weight: 600;
            border-radius: 6px;
            cursor: pointer;
            font-family: inherit;
        }

        .btn-back {
            background-color: #edf2f7;
            color: #4a5568;
            border: 1px solid #cbd5e0;
        }

        .btn-print {
            background-color: #0a2240;
            color: #ffffff;
            border: none;
        }

        .form-sheet {
            background-color: #ffffff;
            max-width: 820px;
            margin: 0 auto;
            padding: 32px 36px;
            border-radius: 10px;
            border: 1px solid #e2e8f0;
            box-shadow: 0 4px 18px rgba(0, 0, 0, 0.05);
        }

        .header-section {
            display: flex;
            justify-content: space-between;
            align-items: center;
            margin-bottom: 18px;
        }

        .academy-logo {
            max-height: 72px;
            object-fit: contain;
        }

        .logo-fallback {
            width: 68px;
            height: 68px;
            border-radius: 50%;
            background-color: #0a2240;
            color: #ffffff;
            display: flex;
            align-items: center;
            justify-content: center;
            font-weight: 700;
            font-size: 20px;
            letter-spacing: 1px;
        }

        .academy-details {
            text-align: right;
        }

        .academy-name {
            font-size: 20px;
            font-weight: 700;
            color: #0a2240;
            margin: 0 0 2px 0;
        }

        .academy-motto {
            font-size: 11px;
            font-style: italic;
            color: #e62b1e;
            margin: 0 0 6px 0;
            font-weight: 500;
        }

        .academy-contact {
            font-size: 12px;
            color: #4a5568;
            margin: 1px 0;
        }

        .divider {
            height: 4px;
            background: linear-gradient(90deg, #0a2240 0%, #e62b1e 100%);
            border-radius: 2px;
            margin-bottom: 18px;
        }

        .doc-title-row {
            display: flex;
            justify-content: space-between;
            align-items: flex-end;
            margin-bottom: 18px;
            gap: 12px;
        }

        .doc-title {
            font-size: 18px;
            font-weight: 700;
            color: #0a2240;
            text-transform: uppercase;
            letter-spacing: 0.6px;
            margin: 0;
        }

        .doc-meta {
            text-align: right;
            font-size: 12px;
            color: #4a5568;
            line-height: 1.45;
        }

        .section {
            margin-bottom: 18px;
        }

        .section-heading {
            font-size: 13px;
            font-weight: 700;
            text-transform: uppercase;
            letter-spacing: 0.6px;
            color: #ffffff;
            background-color: #0a2240;
            padding: 7px 12px;
            border-radius: 5px;
            margin: 0 0 12px 0;
        }

        .child-layout {
            display: flex;
            gap: 18px;
            align-items: flex-start;
        }

        .child-fields {
            flex: 1;
        }

        .passport-box {
            width: 108px;
            flex-shrink: 0;
            text-align: center;
        }

        .passport-photo {
            width: 104px;
            height: 124px;
            object-fit: cover;
            border-radius: 6px;
            border: 1px solid #cbd5e0;
        }

        .passport-placeholder {
            width: 104px;
            height: 124px;
            border-radius: 6px;
            border: 1px dashed #a0aec0;
            background-color: #f8fafc;
            color: #718096;
            font-size: 11px;
            display: flex;
            align-items: center;
            justify-content: center;
            text-align: center;
        }

        .info-grid {
            display: grid;
            grid-template-columns: repeat(2, 1fr);
            gap: 10px 16px;
            background-color: #f8fafc;
            border: 1px solid #e2e8f0;
            border-radius: 6px;
            padding: 14px;
        }

        .info-item.full-width {
            grid-column: span 2;
        }

        .info-label {
            font-size: 10px;
            font-weight: 600;
            text-transform: uppercase;
            letter-spacing: 0.5px;
            color: #718096;
            margin-bottom: 2px;
        }

        .info-value {
            font-size: 13px;
            font-weight: 500;
            color: #1a202c;
            word-break: break-word;
        }

        .health-banner {
            margin-top: 10px;
            padding: 10px 14px;
            border-radius: 6px;
            border-left: 4px solid ${child.healthy ? '#2f855a' : '#e62b1e'};
            background-color: ${child.healthy ? '#f0fff4' : '#fff5f5'};
            font-size: 13px;
        }

        .consent-box {
            background-color: #f8fafc;
            border: 1px solid #cbd5e0;
            border-left: 4px solid #0a2240;
            border-radius: 6px;
            padding: 14px 16px;
            font-size: 13px;
            line-height: 1.65;
            color: #1a202c;
        }

        .consent-lead {
            font-weight: 600;
            color: #0a2240;
            margin: 0 0 8px 0;
        }

        .consent-statement {
            margin: 0 0 12px 0;
        }

        .media-consent-row {
            display: flex;
            align-items: center;
            gap: 18px;
            padding-top: 10px;
            border-top: 1px dashed #cbd5e0;
            font-size: 13px;
            font-weight: 600;
        }

        .checkbox-option {
            font-size: 14px;
            font-weight: 600;
            color: #0a2240;
        }

        .signature-section {
            margin-top: 20px;
            border: 1px solid #cbd5e0;
            border-radius: 6px;
            padding: 16px 18px;
        }

        .signature-intro {
            font-size: 12px;
            color: #4a5568;
            margin: 0 0 16px 0;
        }

        .signature-grid {
            display: grid;
            grid-template-columns: 1.4fr 1fr;
            gap: 24px 28px;
        }

        .signature-field {
            display: flex;
            flex-direction: column;
        }

        .signature-space {
            height: 44px;
            border-bottom: 1.5px solid #2d3748;
            margin-bottom: 6px;
            display: flex;
            align-items: flex-end;
            padding-bottom: 4px;
            font-size: 13px;
            font-weight: 500;
            color: #1a202c;
        }

        .signature-caption {
            font-size: 11px;
            font-weight: 600;
            text-transform: uppercase;
            letter-spacing: 0.4px;
            color: #4a5568;
        }

        .office-divider {
            margin: 18px 0 12px 0;
            border-top: 1px dashed #cbd5e0;
            padding-top: 10px;
            font-size: 11px;
            font-weight: 700;
            text-transform: uppercase;
            letter-spacing: 0.5px;
            color: #718096;
        }

        @media print {
            body {
                background-color: #ffffff;
                padding: 0;
            }
            .no-print-bar {
                display: none !important;
            }
            .form-sheet {
                max-width: 100%;
                border: none;
                box-shadow: none;
                padding: 0;
            }
        }
    </style>
</head>
<body>
    <div class="no-print-bar">
        <button onclick="window.history.back()" class="btn btn-back">Go Back</button>
        <button onclick="window.print()" class="btn btn-print">Print Consent Form</button>
    </div>

    <div class="form-sheet">
        <div class="header-section">
            <div>
                ${logoBase64 ? `<img src="${logoBase64}" class="academy-logo" alt="Pioneers Football Academy Logo">` : `<div class="logo-fallback">PFA</div>`}
            </div>
            <div class="academy-details">
                <h1 class="academy-name">PIONEERS FOOTBALL ACADEMY</h1>
                <p class="academy-motto">Dedication and Loyalty${centre?.name ? ` — ${escapeHtml(centre.name)}` : ''}</p>
                ${centre?.address ? `<p class="academy-contact">${escapeHtml(centre.address)}</p>` : ''}
                <p class="academy-contact">Email: info@pioneersfootballacademy.com</p>
                <p class="academy-contact">Phone: ${escapeHtml(centre?.phone || '+234 (0) 803 762 9350')}</p>
            </div>
        </div>

        <div class="divider"></div>

        <div class="doc-title-row">
            <h2 class="doc-title">Parental Consent &amp; Child Registration Form</h2>
            <div class="doc-meta">
                <div><strong>Ref:</strong> ${escapeHtml(form.referenceNumber)}</div>
                <div><strong>Generated:</strong> ${escapeHtml(formatDisplayDate(form.generatedAt))}</div>
            </div>
        </div>

        <div class="section">
            <h3 class="section-heading">1. Child / Player Details</h3>
            <div class="child-layout">
                <div class="child-fields">
                    <div class="info-grid">
                        <div class="info-item">
                            <div class="info-label">Full Name</div>
                            <div class="info-value">${escapeHtml(child.fullName)}</div>
                        </div>
                        <div class="info-item">
                            <div class="info-label">Date of Birth / Age</div>
                            <div class="info-value">${escapeHtml(formatDisplayDate(child.dateOfBirth))} (${escapeHtml(child.age)})</div>
                        </div>
                        <div class="info-item">
                            <div class="info-label">Training Centre</div>
                            <div class="info-value">${escapeHtml(centre?.name || '—')}</div>
                        </div>
                        <div class="info-item">
                            <div class="info-label">Registration Date</div>
                            <div class="info-value">${escapeHtml(formatDisplayDate(child.registrationDate))}</div>
                        </div>
                        <div class="info-item">
                            <div class="info-label">Player Account ID</div>
                            <div class="info-value">${escapeHtml(child.accountId || child.playerId)}</div>
                        </div>
                        <div class="info-item">
                            <div class="info-label">State of Origin / Country</div>
                            <div class="info-value">${escapeHtml(originSummary)}</div>
                        </div>
                        <div class="info-item">
                            <div class="info-label">Phone / Email</div>
                            <div class="info-value">${escapeHtml([child.phone, child.email].filter(Boolean).join(' / ') || '—')}</div>
                        </div>
                        <div class="info-item">
                            <div class="info-label">Football Profile</div>
                            <div class="info-value">${escapeHtml(profileSummary)}</div>
                        </div>
                        <div class="info-item full-width">
                            <div class="info-label">Residential Address</div>
                            <div class="info-value">${escapeHtml(childAddress)}</div>
                        </div>
                    </div>
                </div>
                <div class="passport-box">
                    ${safePassportImg}
                </div>
            </div>

            <div class="health-banner">
                <strong>Medical / Health Declaration:</strong> ${escapeHtml(healthSummary)}
            </div>
        </div>

        <div class="section">
            <h3 class="section-heading">2. Parent / Guardian Details</h3>
            <div class="info-grid">
                <div class="info-item">
                    <div class="info-label">Parent / Guardian Name</div>
                    <div class="info-value">${escapeHtml(parent.fullName)}</div>
                </div>
                <div class="info-item">
                    <div class="info-label">Relationship to Child</div>
                    <div class="info-value">${escapeHtml(parent.relationship || '—')}</div>
                </div>
                <div class="info-item">
                    <div class="info-label">Phone Number</div>
                    <div class="info-value">${escapeHtml(parent.phone)}</div>
                </div>
                <div class="info-item">
                    <div class="info-label">Email Address</div>
                    <div class="info-value">${escapeHtml(parent.email || '—')}</div>
                </div>
                <div class="info-item">
                    <div class="info-label">Occupation</div>
                    <div class="info-value">${escapeHtml(parent.occupation || '—')}</div>
                </div>
                <div class="info-item">
                    <div class="info-label">Portal Username</div>
                    <div class="info-value">${escapeHtml(parent.username || '—')}</div>
                </div>
                <div class="info-item full-width">
                    <div class="info-label">Residential Address</div>
                    <div class="info-value">${escapeHtml(parent.address)}</div>
                </div>
            </div>
        </div>

        <div class="section">
            <h3 class="section-heading">3. Parental Consent &amp; Declaration</h3>
            <div class="consent-box">
                <p class="consent-lead">
                    I, ${escapeHtml(parent.fullName)}, as the ${escapeHtml(parent.relationship || 'Parent / Guardian')} of ${escapeHtml(child.fullName)}, hereby declare and confirm:
                </p>
                <p class="consent-statement">${escapeHtml(form.consent.statement)}</p>
                <div class="media-consent-row">
                    <span>Photography / Video Permission:</span>
                    <span class="checkbox-option">${yesBox} Yes</span>
                    <span class="checkbox-option">${noBox} No</span>
                </div>
            </div>
        </div>

        <div class="signature-section">
            <p class="signature-intro">
                By signing below on this printed hardcopy, I confirm that all child and parent details above are accurate and that I grant the consent stated in Section 3.
            </p>

            <div class="signature-grid">
                <div class="signature-field">
                    <div class="signature-space">${escapeHtml(form.signatureSection.parentFullName)}</div>
                    <div class="signature-caption">Parent / Guardian Full Name</div>
                </div>
                <div class="signature-field">
                    <div class="signature-space"></div>
                    <div class="signature-caption">${escapeHtml(form.signatureSection.dateLabel)} (DD / MM / YYYY)</div>
                </div>
                <div class="signature-field">
                    <div class="signature-space"></div>
                    <div class="signature-caption">${escapeHtml(form.signatureSection.parentSignatureLabel)}</div>
                </div>
                <div class="signature-field">
                    <div class="signature-space"></div>
                    <div class="signature-caption">Phone Number (Confirmation)</div>
                </div>
            </div>

            <div class="office-divider">For Academy Office Use Only</div>
            <div class="signature-grid">
                <div class="signature-field">
                    <div class="signature-space"></div>
                    <div class="signature-caption">${escapeHtml(form.signatureSection.officialSignatureLabel)}</div>
                </div>
                <div class="signature-field">
                    <div class="signature-space"></div>
                    <div class="signature-caption">${escapeHtml(form.signatureSection.officialDateLabel)} (DD / MM / YYYY)</div>
                </div>
            </div>
        </div>
    </div>
</body>
</html>`;
};

export class ConsentFormService {
    async ensureTableExists(): Promise<void> {
        await AppDataSource.query(`
            CREATE TABLE IF NOT EXISTS child_consent_forms (
                id                BIGSERIAL PRIMARY KEY,
                reference_number  VARCHAR(50) NOT NULL UNIQUE,
                player_id         BIGINT NOT NULL UNIQUE REFERENCES players(id) ON DELETE CASCADE,
                parent_id         BIGINT NOT NULL REFERENCES parents(id) ON DELETE CASCADE,
                centre_id         BIGINT REFERENCES centres(id) ON DELETE SET NULL,
                consent_statement TEXT NOT NULL,
                media_consent     BOOLEAN,
                generated_at      TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at        TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
        `);

        await AppDataSource.query(`
            CREATE INDEX IF NOT EXISTS idx_child_consent_forms_parent
                ON child_consent_forms (parent_id, generated_at DESC);
        `);
        await AppDataSource.query(`
            CREATE INDEX IF NOT EXISTS idx_child_consent_forms_centre
                ON child_consent_forms (centre_id, generated_at DESC);
        `);
        await AppDataSource.query(`
            CREATE INDEX IF NOT EXISTS idx_child_consent_forms_generated_at
                ON child_consent_forms (generated_at DESC);
        `);
    }

    private generateReferenceNumber(): string {
        const year = new Date().getFullYear();
        const suffix = randomBytes(3).toString('hex').toUpperCase();
        return `PFA-CF-${year}-${suffix}`;
    }

    async generateForChild(
        playerDbId: number,
        parentId: number,
        options: GenerateConsentFormOptions = {}
    ): Promise<ChildConsentForm> {
        const formRepository = AppDataSource.getRepository(ChildConsentForm);
        const playerRepository = AppDataSource.getRepository(Player);
        const parentRepository = AppDataSource.getRepository(Parent);

        const existing = await formRepository.findOne({
            where: { player: { id: playerDbId } },
            relations: ['player', 'parent', 'centre']
        });
        if (existing) {
            return existing;
        }

        const player = await playerRepository.findOne({
            where: { id: playerDbId },
            relations: ['centre', 'parent']
        });
        if (!player) {
            throw new AppError(`Player not found with ID: ${playerDbId}`, 404, 'Not Found');
        }

        const parent = await parentRepository.findOne({
            where: { id: parentId },
            relations: ['user']
        });
        if (!parent) {
            throw new AppError(`Parent profile not found for ID: ${parentId}`, 404, 'Not Found');
        }

        const mediaConsent = parseOptionalMediaConsent(options.mediaConsent);
        const now = new Date();

        const form = formRepository.create({
            referenceNumber: this.generateReferenceNumber(),
            player,
            parent,
            centre: player.centre || null,
            consentStatement: DEFAULT_CONSENT_STATEMENT,
            mediaConsent,
            generatedAt: now,
            updatedAt: now
        });

        return await formRepository.save(form);
    }

    async listConsentForms(query: ConsentFormListQuery = {}) {
        const page = Number.isFinite(query.page) && (query.page as number) >= 0 ? Number(query.page) : 0;
        const size = Number.isFinite(query.size) && (query.size as number) > 0 ? Math.min(Number(query.size), 100) : 20;

        const formRepository = AppDataSource.getRepository(ChildConsentForm);
        const qb = formRepository
            .createQueryBuilder('form')
            .leftJoinAndSelect('form.player', 'player')
            .leftJoinAndSelect('form.parent', 'parent')
            .leftJoinAndSelect('form.centre', 'centre')
            .leftJoinAndSelect('player.centre', 'playerCentre');

        if (query.centreId !== undefined && !isNaN(query.centreId)) {
            qb.andWhere('COALESCE(centre.id, playerCentre.id) = :centreId', { centreId: Number(query.centreId) });
        }

        if (query.search && query.search.trim() !== '') {
            const q = `%${query.search.trim().toLowerCase()}%`;
            qb.andWhere(
                `(LOWER(form.referenceNumber) LIKE :search
                  OR LOWER(player.firstName) LIKE :search
                  OR LOWER(player.lastName) LIKE :search
                  OR LOWER(CONCAT(player.firstName, ' ', player.lastName)) LIKE :search
                  OR LOWER(player.playerId) LIKE :search
                  OR LOWER(parent.firstName) LIKE :search
                  OR LOWER(parent.lastName) LIKE :search
                  OR LOWER(CONCAT(parent.firstName, ' ', parent.lastName)) LIKE :search
                  OR LOWER(COALESCE(parent.phone, '')) LIKE :search)`,
                { search: q }
            );
        }

        qb.orderBy('form.generatedAt', 'DESC')
            .addOrderBy('form.id', 'DESC')
            .skip(page * size)
            .take(size);

        const [forms, total] = await qb.getManyAndCount();
        const content: ConsentFormSummaryDto[] = forms.map((form) => this.mapToSummary(form));

        return {
            content,
            pageable: {
                pageNumber: page,
                pageSize: size
            },
            totalElements: total,
            totalPages: Math.ceil(total / size)
        };
    }

    async getConsentFormById(id: number): Promise<ConsentFormDetailDto> {
        const form = await this.findDetailedFormById(id);
        return this.mapToDetail(form);
    }

    async getConsentFormByPlayerIdentifier(playerIdentifier: string): Promise<ConsentFormDetailDto> {
        const form = await this.findDetailedFormByPlayerIdentifier(playerIdentifier);
        return this.mapToDetail(form);
    }

    async getPrintableHtmlById(id: number): Promise<string> {
        const form = await this.findDetailedFormById(id);
        const dto = this.mapToDetail(form);
        return renderPrintableConsentFormHtml(dto, loadAcademyLogoBase64());
    }

    async getPrintableHtmlByPlayerIdentifier(playerIdentifier: string): Promise<string> {
        const form = await this.findDetailedFormByPlayerIdentifier(playerIdentifier);
        const dto = this.mapToDetail(form);
        return renderPrintableConsentFormHtml(dto, loadAcademyLogoBase64());
    }

    private async findDetailedFormById(id: number): Promise<ChildConsentForm> {
        if (!Number.isInteger(id) || id <= 0) {
            throw new AppError('Invalid consent form ID', 400, 'Bad Request');
        }

        const formRepository = AppDataSource.getRepository(ChildConsentForm);
        const form = await formRepository.findOne({
            where: { id },
            relations: [
                'player',
                'player.playerProfile',
                'player.playerProfile.category',
                'player.centre',
                'player.account',
                'parent',
                'parent.user',
                'centre'
            ]
        });

        if (!form) {
            throw new AppError(`Consent form not found for ID: ${id}`, 404, 'Not Found');
        }

        return form;
    }

    private async findDetailedFormByPlayerIdentifier(playerIdentifier: string): Promise<ChildConsentForm> {
        const trimmed = String(playerIdentifier || '').trim();
        if (!trimmed) {
            throw new AppError('Player identifier is required', 400, 'Bad Request');
        }

        const formRepository = AppDataSource.getRepository(ChildConsentForm);
        const isNumericId = /^\d+$/.test(trimmed);

        const form = await formRepository.findOne({
            where: isNumericId
                ? { player: { id: parseInt(trimmed, 10) } }
                : { player: { playerId: trimmed } },
            relations: [
                'player',
                'player.playerProfile',
                'player.playerProfile.category',
                'player.centre',
                'player.account',
                'parent',
                'parent.user',
                'centre'
            ]
        });

        if (!form) {
            throw new AppError(`Consent form not found for player: ${trimmed}`, 404, 'Not Found');
        }

        return form;
    }

    private formatFullName(parts: Array<string | null | undefined>): string {
        return parts
            .map((p) => (p ? p.trim() : ''))
            .filter(Boolean)
            .join(' ');
    }

    private mapToSummary(form: ChildConsentForm): ConsentFormSummaryDto {
        const player = form.player;
        const parent = form.parent;
        const centre = form.centre || player?.centre || null;

        return {
            id: Number(form.id),
            referenceNumber: form.referenceNumber,
            generatedAt: form.generatedAt instanceof Date ? form.generatedAt.toISOString() : String(form.generatedAt),
            playerDbId: Number(player.id),
            playerId: player.playerId,
            childFullName: this.formatFullName([player.firstName, player.middleName, player.lastName]),
            dateOfBirth: player.dateOfBirth,
            centreId: centre ? Number(centre.id) : null,
            centreCode: centre ? centre.code : null,
            centreName: centre ? centre.name : null,
            parentId: Number(parent.id),
            parentFullName: this.formatFullName([parent.title, parent.firstName, parent.lastName]),
            parentPhone: parent.phone,
            mediaConsent: form.mediaConsent ?? null,
            printUrl: `/api/v1/consent-forms/${Number(form.id)}/print`
        };
    }

    private mapToDetail(form: ChildConsentForm): ConsentFormDetailDto {
        const player = form.player;
        const parent = form.parent;
        const centre = form.centre || player?.centre || null;
        const profile = player?.playerProfile || null;

        const childFullName = this.formatFullName([player.firstName, player.middleName, player.lastName]);
        const parentFullName = this.formatFullName([parent.title, parent.firstName, parent.lastName]);

        return {
            id: Number(form.id),
            referenceNumber: form.referenceNumber,
            generatedAt: form.generatedAt instanceof Date ? form.generatedAt.toISOString() : String(form.generatedAt),
            child: {
                id: Number(player.id),
                playerId: player.playerId,
                accountId: player.account?.accountId || null,
                firstName: player.firstName,
                middleName: player.middleName || '',
                lastName: player.lastName,
                fullName: childFullName,
                dateOfBirth: player.dateOfBirth,
                age: AgeCalculator.getAgeInYearsAndDays(player.dateOfBirth),
                registrationDate: player.registrationDate,
                email: player.email || '',
                phone: player.phone || '',
                address: player.address || '',
                stateOfOrigin: player.stateOfOrigin || '',
                country: player.country || '',
                healthy: Boolean(player.healthy),
                healthConcernDescription: player.healthConcernDescription || '',
                passportUrl: player.passportUrl || null,
                centre: centre
                    ? {
                          id: Number(centre.id),
                          code: centre.code,
                          name: centre.name,
                          address: centre.address || '',
                          phone: centre.phone || ''
                      }
                    : null,
                profile: profile
                    ? {
                          category: profile.category?.name || 'GENERAL',
                          position: profile.position ?? null,
                          dominantFoot: profile.dominantFoot,
                          heightCm: Number(profile.heightCm || 0),
                          weightKg: Number(profile.weightKg || 0)
                      }
                    : null
            },
            parent: {
                id: Number(parent.id),
                title: parent.title || '',
                firstName: parent.firstName,
                lastName: parent.lastName,
                fullName: parentFullName,
                relationship: parent.relationship || '',
                phone: parent.phone,
                email: parent.email || '',
                address: parent.address,
                occupation: parent.occupation || '',
                username: parent.user?.username || ''
            },
            consent: {
                statement: form.consentStatement,
                mediaConsent: form.mediaConsent ?? null
            },
            signatureSection: {
                parentFullName,
                parentSignatureLabel: 'Parent / Guardian Signature',
                dateLabel: 'Date',
                officialSignatureLabel: 'Academy Official (Director / Admin)',
                officialDateLabel: 'Date'
            }
        };
    }
}

export const consentFormService = new ConsentFormService();
