import 'reflect-metadata';
import bcrypt from 'bcryptjs';
import * as readline from 'readline';
import { AppDataSource } from '../config/database';
import { User } from '../model/User';
import { Role } from '../model/Role';
import { Admin } from '../model/Admin';
import { Director } from '../model/Director';

interface CliOptions {
    username?: string;
    password?: string;
    firstName?: string;
    lastName?: string;
    email?: string;
    requirePasswordChange?: boolean;
    help?: boolean;
}

function parseArgs(argv: string[]): CliOptions {
    const opts: CliOptions = {};
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--help' || arg === '-h') {
            opts.help = true;
        } else if (arg === '--require-password-change') {
            opts.requirePasswordChange = true;
        } else if (arg.startsWith('--')) {
            const [key, inlineVal] = arg.slice(2).split('=');
            const val = inlineVal !== undefined ? inlineVal : argv[++i];
            switch (key) {
                case 'username':
                    opts.username = val;
                    break;
                case 'password':
                    opts.password = val;
                    break;
                case 'firstName':
                case 'first-name':
                    opts.firstName = val;
                    break;
                case 'lastName':
                case 'last-name':
                    opts.lastName = val;
                    break;
                case 'email':
                    opts.email = val;
                    break;
                case 'requirePasswordChange':
                    opts.requirePasswordChange = val === 'true';
                    break;
            }
        }
    }
    return opts;
}

function printUsage() {
    console.log(`
Create a new user with BOTH ROLE_ADMIN and ROLE_DIRECTOR roles.

Usage:
  npm run create:admin-director -- \\
    --username <username> \\
    --password <password> \\
    --firstName <firstName> \\
    --lastName <lastName> \\
    --email <email> \\
    [--require-password-change]

If any required option is omitted, you will be prompted interactively.
`);
}

function ask(rl: readline.Interface, prompt: string): Promise<string> {
    return new Promise((resolve) => rl.question(prompt, (answer) => resolve(answer.trim())));
}

async function resolveInputs(opts: CliOptions) {
    const needsPrompt = !opts.username || !opts.password || !opts.firstName || !opts.lastName || !opts.email;
    if (!needsPrompt) {
        return {
            username: opts.username!.trim(),
            password: opts.password!,
            firstName: opts.firstName!.trim(),
            lastName: opts.lastName!.trim(),
            email: opts.email!.trim().toLowerCase(),
            requirePasswordChange: Boolean(opts.requirePasswordChange)
        };
    }

    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    try {
        const username = opts.username || (await ask(rl, 'Username: '));
        const password = opts.password || (await ask(rl, 'Password: '));
        const firstName = opts.firstName || (await ask(rl, 'First Name: '));
        const lastName = opts.lastName || (await ask(rl, 'Last Name: '));
        const email = opts.email || (await ask(rl, 'Email: '));
        return {
            username: username.trim(),
            password,
            firstName: firstName.trim(),
            lastName: lastName.trim(),
            email: email.trim().toLowerCase(),
            requirePasswordChange: Boolean(opts.requirePasswordChange)
        };
    } finally {
        rl.close();
    }
}

async function main() {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.help) {
        printUsage();
        process.exit(0);
    }

    const input = await resolveInputs(opts);
    if (!input.username || !input.password || !input.firstName || !input.lastName || !input.email) {
        console.error('Error: username, password, firstName, lastName, and email are all required.');
        printUsage();
        process.exit(1);
    }

    await AppDataSource.initialize();

    try {
        const result = await AppDataSource.transaction(async (manager) => {
            const userRepo = manager.getRepository(User);
            const roleRepo = manager.getRepository(Role);
            const adminRepo = manager.getRepository(Admin);
            const directorRepo = manager.getRepository(Director);

            const existingUser = await userRepo.findOne({ where: { username: input.username } });
            if (existingUser) {
                throw new Error(`Username '${input.username}' is already taken.`);
            }

            const existingAdminEmail = await adminRepo.findOne({ where: { email: input.email } });
            const existingDirectorEmail = await directorRepo.findOne({ where: { email: input.email } });
            if (existingAdminEmail || existingDirectorEmail) {
                throw new Error(`Email '${input.email}' is already registered on an admin/director profile.`);
            }

            const adminRole = await roleRepo.findOne({ where: { name: 'ROLE_ADMIN' } });
            const directorRole = await roleRepo.findOne({ where: { name: 'ROLE_DIRECTOR' } });
            if (!adminRole || !directorRole) {
                throw new Error('Required roles (ROLE_ADMIN, ROLE_DIRECTOR) are not initialized in the database.');
            }

            const hashedPassword = await bcrypt.hash(input.password, 10);
            const user = userRepo.create({
                username: input.username,
                password: hashedPassword,
                enabled: true,
                requirePasswordChange: input.requirePasswordChange,
                roles: [adminRole, directorRole]
            });
            const savedUser = await userRepo.save(user);

            const currentYear = new Date().getFullYear();

            const adminSeqRow = await manager.query("SELECT nextval('admin_id_seq') AS nextval");
            const adminEmployeeId = `ADM-${currentYear}-${String(parseInt(adminSeqRow[0].nextval, 10)).padStart(4, '0')}`;

            const directorSeqRow = await manager.query("SELECT nextval('admin_id_seq') AS nextval");
            const directorEmployeeId = `DIR-${currentYear}-${String(parseInt(directorSeqRow[0].nextval, 10)).padStart(4, '0')}`;

            const admin = adminRepo.create({
                id: Number(savedUser.id),
                firstName: input.firstName,
                lastName: input.lastName,
                email: input.email,
                employeeId: adminEmployeeId,
                user: savedUser
            });
            await adminRepo.save(admin);

            const director = directorRepo.create({
                id: Number(savedUser.id),
                firstName: input.firstName,
                lastName: input.lastName,
                email: input.email,
                employeeId: directorEmployeeId,
                user: savedUser
            });
            await directorRepo.save(director);

            return {
                userId: Number(savedUser.id),
                username: savedUser.username,
                roles: ['ROLE_ADMIN', 'ROLE_DIRECTOR'],
                adminEmployeeId,
                directorEmployeeId,
                email: input.email,
                requirePasswordChange: savedUser.requirePasswordChange
            };
        });

        console.log('Successfully created dual-role Admin + Director user:');
        console.table(result);
    } finally {
        await AppDataSource.destroy();
    }
}

main().catch((err) => {
    console.error('Failed to create Admin + Director user:', err.message || err);
    process.exit(1);
});
