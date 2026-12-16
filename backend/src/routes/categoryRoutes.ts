import { Router, Request, Response } from 'express';
import prisma from '../utils/prisma';

const router = Router();

router.get('/', async (req: Request, res: Response) => {
  try {
    const categories = await prisma.reportCategory.findMany({
      orderBy: { createdAt: 'asc' }
    });
    
    // Transform to match the frontend expected structure
    const transformed = categories.map(c => ({
      id: c.code,
      name: c.name,
      description: c.description
    }));
    
    res.json({ categories: transformed });
  } catch (error) {
    console.error('Error fetching categories:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.get('/:id/subcategories', async (req: Request, res: Response) => {
  try {
    const id = (req.params.id as string).toUpperCase();
    
    const category = await prisma.reportCategory.findUnique({
      where: { code: id },
      include: { subcategories: true }
    });
    
    if (!category) {
      return res.status(404).json({ error: 'Category not found' });
    }
    
    // Transform to match the frontend expected structure
    const transformed = category.subcategories.map(s => ({
      id: s.code,
      name: s.name
    }));
    
    res.json({ subcategories: transformed });
  } catch (error) {
    console.error('Error fetching subcategories:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
