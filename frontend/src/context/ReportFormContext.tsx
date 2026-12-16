import React, { createContext, useContext, useState } from 'react';
import L from 'leaflet';

export interface Category {
  id: string;
  name: string;
  description: string;
}

export interface Subcategory {
  id: string;
  name: string;
}

export const FALLBACK_CATEGORIES: Category[] = [
  {
    id: 'ROAD',
    name: 'Infrastruktur Jalan',
    description: 'Jalan berlubang, retak, amblas, atau kerusakan permukaan jalan',
  },
  {
    id: 'DRAINAGE',
    name: 'Sistem Drainase',
    description: 'Saluran air tersumbat, banjir, genangan, atau drainase rusak',
  },
  {
    id: 'PUBLIC_FACILITY',
    name: 'Fasilitas Publik',
    description: 'Kerusakan taman kota, bangku umum, halte, atau tempat sampah',
  },
  {
    id: 'STREET_LIGHTING',
    name: 'Penerangan Jalan',
    description: 'Lampu jalan mati, berkedip, tiang miring, atau armatur rusak',
  },
  {
    id: 'SIDEWALK',
    name: 'Trotoar & Pejalan Kaki',
    description: 'Trotoar rusak, berlubang, atau akses pejalan kaki terhalang',
  },
  {
    id: 'TRAFFIC',
    name: 'Rambu & Lalu Lintas',
    description: 'Rambu jalan rusak, hilang, atau lampu lalu lintas padam',
  },
  {
    id: 'OTHER',
    name: 'Lainnya',
    description: 'Gangguan fasilitas dan infrastruktur perkotaan lainnya',
  },
];

export const FALLBACK_SUBCATEGORIES: Record<string, Subcategory[]> = {
  ROAD: [
    { id: 'POTHOLE', name: 'Jalan Berlubang' },
    { id: 'ROAD_CRACK', name: 'Jalan Retak' },
    { id: 'DAMAGED_SURFACE', name: 'Kerusakan Permukaan' },
    { id: 'UNEVEN_ROAD', name: 'Jalan Tidak Rata' },
    { id: 'ROAD_OTHER', name: 'Lainnya' },
  ],
  DRAINAGE: [
    { id: 'CLOGGED_DRAINAGE', name: 'Saluran Tersumbat' },
    { id: 'DAMAGED_DRAINAGE', name: 'Saluran Rusak' },
    { id: 'FLOODING', name: 'Banjir / Genangan' },
    { id: 'DRAINAGE_BLOCKAGE', name: 'Sumbatan Drainase' },
    { id: 'DRAINAGE_OTHER', name: 'Lainnya' },
  ],
  PUBLIC_FACILITY: [
    { id: 'DAMAGED_PUBLIC_FACILITY', name: 'Fasilitas Umum Rusak' },
    { id: 'DAMAGED_PARK', name: 'Taman Rusak' },
    { id: 'DAMAGED_BENCH', name: 'Bangku Rusak' },
    { id: 'DAMAGED_TRASH_BIN', name: 'Tempat Sampah Rusak' },
    { id: 'PUBLIC_FACILITY_OTHER', name: 'Lainnya' },
  ],
  STREET_LIGHTING: [
    { id: 'LIGHT_OFF', name: 'Lampu Mati' },
    { id: 'DAMAGED_POLE', name: 'Tiang Rusak' },
    { id: 'DAMAGED_FIXTURE', name: 'Armatur Rusak' },
    { id: 'STREET_LIGHTING_OTHER', name: 'Lainnya' },
  ],
  SIDEWALK: [
    { id: 'DAMAGED_SIDEWALK', name: 'Trotoar Rusak' },
    { id: 'BLOCKED_SIDEWALK', name: 'Trotoar Terhalang' },
    { id: 'DAMAGED_PEDESTRIAN_FACILITY', name: 'Fasilitas Pejalan Kaki Rusak' },
    { id: 'SIDEWALK_OTHER', name: 'Lainnya' },
  ],
  TRAFFIC: [
    { id: 'DAMAGED_SIGN', name: 'Rambu Rusak' },
    { id: 'MISSING_SIGN', name: 'Rambu Hilang' },
    { id: 'BROKEN_TRAFFIC_LIGHT', name: 'Lampu Lalu Lintas Rusak' },
    { id: 'DAMAGED_TRAFFIC_FACILITY', name: 'Fasilitas Lalu Lintas Rusak' },
    { id: 'TRAFFIC_OTHER', name: 'Lainnya' },
  ],
  OTHER: [
    { id: 'OTHER_INFRASTRUCTURE', name: 'Infrastruktur Lainnya' },
  ],
};

export interface ReportFormContextValue {
  step: number;
  setStep: React.Dispatch<React.SetStateAction<number>>;
  selectedCategory: string;
  setSelectedCategory: React.Dispatch<React.SetStateAction<string>>;
  selectedSubcategory: string;
  setSelectedSubcategory: React.Dispatch<React.SetStateAction<string>>;
  description: string;
  setDescription: React.Dispatch<React.SetStateAction<string>>;
  address: string;
  setAddress: React.Dispatch<React.SetStateAction<string>>;
  position: L.LatLng | null;
  setPosition: React.Dispatch<React.SetStateAction<L.LatLng | null>>;
  files: File[];
  setFiles: React.Dispatch<React.SetStateAction<File[]>>;
  filePreviews: string[];
  setFilePreviews: React.Dispatch<React.SetStateAction<string[]>>;
  resetForm: () => void;
}

const ReportFormContext = createContext<ReportFormContextValue | null>(null);

export const useReportFormState = (): ReportFormContextValue => {
  const [step, setStep] = useState<number>(1);
  const [selectedCategory, setSelectedCategory] = useState<string>('');
  const [selectedSubcategory, setSelectedSubcategory] = useState<string>('');
  const [description, setDescription] = useState<string>('');
  const [address, setAddress] = useState<string>('');
  const [position, setPosition] = useState<L.LatLng | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [filePreviews, setFilePreviews] = useState<string[]>([]);

  const resetForm = () => {
    setStep(1);
    setSelectedCategory('');
    setSelectedSubcategory('');
    setDescription('');
    setAddress('');
    setPosition(null);
    filePreviews.forEach((url) => URL.revokeObjectURL(url));
    setFiles([]);
    setFilePreviews([]);
  };

  return {
    step,
    setStep,
    selectedCategory,
    setSelectedCategory,
    selectedSubcategory,
    setSelectedSubcategory,
    description,
    setDescription,
    address,
    setAddress,
    position,
    setPosition,
    files,
    setFiles,
    filePreviews,
    setFilePreviews,
    resetForm,
  };
};

export const ReportFormProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const value = useReportFormState();
  return <ReportFormContext.Provider value={value}>{children}</ReportFormContext.Provider>;
};

export const useReportForm = (): ReportFormContextValue => {
  const context = useContext(ReportFormContext);
  const fallbackState = useReportFormState();
  return context || fallbackState;
};

