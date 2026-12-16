import { Request, Response } from 'express';
import prisma from '../utils/prisma';

export const getNotifications = async (req: Request, res: Response): Promise<any> => {
  try {
    const user = (req as any).user;
    const limit = req.query.limit ? parseInt(req.query.limit as string) : 50;
    
    // In this app, admins and gov agents see all notifications, or we scope by userId
    const notifications = await prisma.notification.findMany({
      where: user.role === 'CITIZEN' ? { userId: user.id } : undefined,
      orderBy: { createdAt: 'desc' },
      take: limit
    });
    
    res.json({ notifications });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error });
  }
};

export const markAsRead = async (req: Request, res: Response): Promise<any> => {
  try {
    const { id } = req.params;
    
    await prisma.notification.update({
      where: { id: id as string },
      data: { isRead: true }
    });
    
    res.json({ message: 'Notification marked as read' });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error });
  }
};

export const markAllAsRead = async (req: Request, res: Response): Promise<any> => {
  try {
    const user = (req as any).user;
    
    await prisma.notification.updateMany({
      where: user.role === 'CITIZEN' ? { userId: user.id, isRead: false } : { isRead: false },
      data: { isRead: true }
    });
    
    res.json({ message: 'All notifications marked as read' });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error });
  }
};
