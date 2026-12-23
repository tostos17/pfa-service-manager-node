import { AppDataSource } from '../../config/database';
import { AppError } from '../../error/AppError';
import { ChildConsentForm } from '../../model/ChildConsentForm';
import { Player } from '../../model/Player';
import { Parent } from '../../model/Parent';
import {
    ConsentFormService,
    DEFAULT_CONSENT_STATEMENT,
    loadAcademyLogoBase64,
    parseOptionalMediaConsent,
    renderPrintableConsentFormHtml
} from '../ConsentFormService';
import { ACADEMY_LOGO_DATA_URI } from '../../assets/academyLogo';

describe('ConsentFormService', () => {
    afterEach(() => {
        jest.restoreAllMocks();
    });

    const sampleFormEntity: any = {
        id: 17,
        referenceNumber: 'PFA-CF-2026-A1B2C3',
        consentStatement: DEFAULT_CONSENT_STATEMENT,
        mediaConsent: null,
        generatedAt: new Date('2026-12-23T10:30:00.000Z'),
        updatedAt: new Date('2026-12-23T10:30:00.000Z'),
        player: {
            id: 501,
            playerId: '8e2e6c01-9f31-42f0-9b5f-123456789abc',
            firstName: 'Chidi',
            middleName: 'Emeka',
            lastName: 'Okafor',
            dateOfBirth: '2014-06-15',
            registrationDate: '2026-12-23',
            email: 'chidi@example.com',
            phone: '+2348090001111',
            address: '12 Victoria Island, Lagos',
            stateOfOrigin: 'Anambra',
            country: 'Nigeria',
            healthy: false,
            healthConcernDescription: 'Mild asthma (carries inhaler)',
            passportUrl: 'https://cdn.example.com/passports/chidi.jpg',
            account: { accountId: 'PFA-OWU-OKAFOR-C-2026-AB12' },
            centre: {
                id: 1,
                code: 'OWU',
                name: 'Owutu Centre',
                address: 'Owutu, Ikorodu, Lagos',
                phone: '+2348037629350'
            },
            playerProfile: {
                heightCm: 145,
                weightKg: 38,
                dominantFoot: 'RIGHT',
                position: 'MIDFIELDER',
                category: { name: 'U13' }
            }
        },
        parent: {
            id: 201,
            title: 'Mrs',
            firstName: 'Ngozi',
            lastName: 'Okafor',
            relationship: 'Mother',
            phone: '+2348012345678',
            email: null,
            address: '12 Victoria Island, Lagos',
            occupation: 'Architect',
            user: { username: 'ngozi.okafor' }
        },
        centre: {
            id: 1,
            code: 'OWU',
            name: 'Owutu Centre',
            address: 'Owutu, Ikorodu, Lagos',
            phone: '+2348037629350'
        }
    };

    describe('parseOptionalMediaConsent', () => {
        test('returns null when omitted or empty', () => {
            expect(parseOptionalMediaConsent(undefined)).toBeNull();
            expect(parseOptionalMediaConsent(null)).toBeNull();
            expect(parseOptionalMediaConsent('')).toBeNull();
            expect(parseOptionalMediaConsent('   ')).toBeNull();
        });

        test('parses boolean and string yes/no values', () => {
            expect(parseOptionalMediaConsent(true)).toBe(true);
            expect(parseOptionalMediaConsent('true')).toBe(true);
            expect(parseOptionalMediaConsent('YES')).toBe(true);
            expect(parseOptionalMediaConsent(false)).toBe(false);
            expect(parseOptionalMediaConsent('false')).toBe(false);
            expect(parseOptionalMediaConsent('no')).toBe(false);
        });

        test('throws 400 AppError for unrecognized non-empty value', () => {
            expect(() => parseOptionalMediaConsent('maybe')).toThrow(AppError);
        });
    });

    describe('generateForChild', () => {
        test('creates and persists a consent form with official statement and unique reference', async () => {
            const formRepo = {
                findOne: jest.fn().mockResolvedValue(null),
                create: jest.fn((data) => ({ ...data })),
                save: jest.fn(async (data) => ({ ...data, id: 17 }))
            };
            const playerRepo = {
                findOne: jest.fn().mockResolvedValue(sampleFormEntity.player)
            };
            const parentRepo = {
                findOne: jest.fn().mockResolvedValue(sampleFormEntity.parent)
            };

            jest.spyOn(AppDataSource, 'getRepository').mockImplementation((entity: any) => {
                if (entity === ChildConsentForm) return formRepo as any;
                if (entity === Player) return playerRepo as any;
                if (entity === Parent) return parentRepo as any;
                return {} as any;
            });

            const service = new ConsentFormService();
            const saved = await service.generateForChild(501, 201, { mediaConsent: 'true' });

            expect(saved.id).toBe(17);
            expect(saved.referenceNumber).toMatch(/^PFA-CF-\d{4}-[A-F0-9]{6}$/);
            expect(saved.consentStatement).toBe(DEFAULT_CONSENT_STATEMENT);
            expect(saved.mediaConsent).toBe(true);
            expect(formRepo.save).toHaveBeenCalledTimes(1);
        });

        test('returns existing consent form without duplicating when already generated', async () => {
            const formRepo = {
                findOne: jest.fn().mockResolvedValue(sampleFormEntity),
                create: jest.fn(),
                save: jest.fn()
            };

            jest.spyOn(AppDataSource, 'getRepository').mockImplementation((entity: any) => {
                if (entity === ChildConsentForm) return formRepo as any;
                return {} as any;
            });

            const service = new ConsentFormService();
            const result = await service.generateForChild(501, 201);

            expect(result.id).toBe(17);
            expect(formRepo.create).not.toHaveBeenCalled();
            expect(formRepo.save).not.toHaveBeenCalled();
        });
    });

    describe('getConsentFormByPlayerIdentifier', () => {
        test('retrieves full child, parent, consent, and signature section data by numeric ID', async () => {
            const formRepo = {
                findOne: jest.fn().mockResolvedValue(sampleFormEntity)
            };
            jest.spyOn(AppDataSource, 'getRepository').mockReturnValue(formRepo as any);

            const service = new ConsentFormService();
            const dto = await service.getConsentFormByPlayerIdentifier('501');

            expect(formRepo.findOne).toHaveBeenCalledWith(
                expect.objectContaining({ where: { player: { id: 501 } } })
            );
            expect(dto.referenceNumber).toBe('PFA-CF-2026-A1B2C3');
            expect(dto.child.fullName).toBe('Chidi Emeka Okafor');
            expect(dto.child.healthy).toBe(false);
            expect(dto.child.healthConcernDescription).toBe('Mild asthma (carries inhaler)');
            expect(dto.child.centre?.name).toBe('Owutu Centre');
            expect(dto.parent.fullName).toBe('Mrs Ngozi Okafor');
            expect(dto.parent.email).toBe('');
            expect(dto.consent.statement).toBe(DEFAULT_CONSENT_STATEMENT);
            expect(dto.consent.mediaConsent).toBeNull();
            expect(dto.signatureSection).toEqual(
                expect.objectContaining({
                    parentFullName: 'Mrs Ngozi Okafor',
                    parentSignatureLabel: 'Parent / Guardian Signature',
                    dateLabel: 'Date'
                })
            );
        });

        test('looks up by UUID playerId when identifier is non-numeric', async () => {
            const formRepo = {
                findOne: jest.fn().mockResolvedValue(sampleFormEntity)
            };
            jest.spyOn(AppDataSource, 'getRepository').mockReturnValue(formRepo as any);

            const service = new ConsentFormService();
            await service.getConsentFormByPlayerIdentifier('8e2e6c01-9f31-42f0-9b5f-123456789abc');

            expect(formRepo.findOne).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: { player: { playerId: '8e2e6c01-9f31-42f0-9b5f-123456789abc' } }
                })
            );
        });

        test('throws 404 when no consent form exists (does not lazily generate for legacy children)', async () => {
            const formRepo = {
                findOne: jest.fn().mockResolvedValue(null)
            };
            jest.spyOn(AppDataSource, 'getRepository').mockReturnValue(formRepo as any);

            const service = new ConsentFormService();
            await expect(service.getConsentFormByPlayerIdentifier('999')).rejects.toMatchObject({
                status: 404
            });
        });
    });

    describe('renderPrintableConsentFormHtml', () => {
        test('renders child details, parent consent, Yes/No checkboxes, hardcopy signature lines, and escapes HTML', async () => {
            const formRepo = {
                findOne: jest.fn().mockResolvedValue({
                    ...sampleFormEntity,
                    player: {
                        ...sampleFormEntity.player,
                        healthConcernDescription: '<script>alert("xss")</script> Peanut allergy'
                    }
                })
            };
            jest.spyOn(AppDataSource, 'getRepository').mockReturnValue(formRepo as any);

            const service = new ConsentFormService();
            const dto = await service.getConsentFormById(17);
            const html = renderPrintableConsentFormHtml(dto);

            expect(html).toContain('Parental Consent &amp; Child Registration Form');
            expect(html).toContain(`src="${ACADEMY_LOGO_DATA_URI}"`);
            expect(html).toContain('class="academy-logo"');
            expect(html).not.toContain('logo-fallback');
            expect(loadAcademyLogoBase64()).toBe(ACADEMY_LOGO_DATA_URI);
            expect(html).toContain('PFA-CF-2026-A1B2C3');
            expect(html).toContain('Chidi Emeka Okafor');
            expect(html).toContain('Mrs Ngozi Okafor');
            expect(html).toContain('I consent to my child taking part in the sport development training.');
            expect(html).toContain('&#9744; Yes');
            expect(html).toContain('&#9744; No');
            expect(html).toContain('Parent / Guardian Signature');
            expect(html).toContain('Academy Official (Director / Admin)');
            expect(html).toContain('@media print');
            expect(html).not.toContain('<script>alert("xss")</script>');
            expect(html).toContain('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt; Peanut allergy');
        });
    });

    describe('listConsentForms', () => {
        test('applies centreId and search filters with pagination', async () => {
            const qb: any = {
                leftJoinAndSelect: jest.fn().mockReturnThis(),
                andWhere: jest.fn().mockReturnThis(),
                orderBy: jest.fn().mockReturnThis(),
                addOrderBy: jest.fn().mockReturnThis(),
                skip: jest.fn().mockReturnThis(),
                take: jest.fn().mockReturnThis(),
                getManyAndCount: jest.fn().mockResolvedValue([[sampleFormEntity], 1])
            };
            const formRepo = {
                createQueryBuilder: jest.fn().mockReturnValue(qb)
            };
            jest.spyOn(AppDataSource, 'getRepository').mockReturnValue(formRepo as any);

            const service = new ConsentFormService();
            const result = await service.listConsentForms({
                search: 'Chidi',
                centreId: 1,
                page: 0,
                size: 10
            });

            expect(qb.andWhere).toHaveBeenCalledTimes(2);
            expect(result.totalElements).toBe(1);
            expect(result.content[0]).toEqual(
                expect.objectContaining({
                    id: 17,
                    referenceNumber: 'PFA-CF-2026-A1B2C3',
                    childFullName: 'Chidi Emeka Okafor',
                    parentFullName: 'Mrs Ngozi Okafor',
                    printUrl: '/api/v1/consent-forms/17/print'
                })
            );
        });
    });
});
