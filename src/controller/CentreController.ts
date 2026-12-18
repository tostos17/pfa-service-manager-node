import { Router } from 'express';
import { centreService } from '../service/CentreService';
import { authenticateJwt, requireRoles } from '../middleware/auth';

const router = Router();

// List centres (authenticated users: Admin, Director, Coach, Parent, Player)
router.get('/', authenticateJwt, async (req, res, next) => {
    try {
        const includeInactive = req.query.includeInactive === 'true';
        const result = await centreService.getAllCentres(includeInactive);
        return res.json({ success: true, body: result });
    } catch (err) {
        next(err);
    }
});

// Get single centre
router.get('/:id', authenticateJwt, async (req, res, next) => {
    try {
        const id = parseInt(req.params.id);
        const result = await centreService.getCentreById(id);
        return res.json({ success: true, body: result });
    } catch (err) {
        next(err);
    }
});

// Create a new centre (Admin & Director)
router.post('/', authenticateJwt, requireRoles(['ADMIN', 'DIRECTOR']), async (req, res, next) => {
    try {
        const result = await centreService.createCentre(req.body);
        return res.status(201).json({
            success: true,
            body: result,
            message: `Centre '${result.name}' created successfully.`
        });
    } catch (err) {
        next(err);
    }
});

// Update an existing centre (Admin & Director)
router.put('/:id', authenticateJwt, requireRoles(['ADMIN', 'DIRECTOR']), async (req, res, next) => {
    try {
        const id = parseInt(req.params.id);
        const result = await centreService.updateCentre(id, req.body);
        return res.json({
            success: true,
            body: result,
            message: `Centre '${result.name}' updated successfully.`
        });
    } catch (err) {
        next(err);
    }
});

export default router;
