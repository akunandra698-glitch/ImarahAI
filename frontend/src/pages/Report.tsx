import React, { useState, useRef, useEffect, useCallback } from 'react';
import { MapContainer, TileLayer, Marker, useMapEvents, useMap } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { Button } from '../components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from '../components/ui/Card';
import { Input, Label } from '../components/ui/Input';
import { Alert, AlertDescription, AlertTitle } from '../components/ui/Alert';
import { useToast } from '../components/ui/Toast';
import {
  useReportForm,
  FALLBACK_CATEGORIES,
  FALLBACK_SUBCATEGORIES,
  type Category,
  type Subcategory,
} from '../context/ReportFormContext';
import {
  ShieldCheck,
  MapPin,
  Camera,
  CheckCircle2,
  ArrowRight,
  ArrowLeft,
  X,
  Droplets,
  Route as RouteIcon,
  Lightbulb,
  Footprints,
  Building2,
  TrafficCone,
  HelpCircle,
  RefreshCw,
  LocateFixed,
} from 'lucide-react';

// Fix leaflet icon issue in React
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
});

const LocationPicker = ({
  position,
  setPosition,
  flyTrigger,
}: {
  position: L.LatLng | null;
  setPosition: (pos: L.LatLng) => void;
  flyTrigger?: number;
}) => {
  const map = useMap();

  useMapEvents({
    click(e) {
      setPosition(e.latlng);
    },
  });

  useEffect(() => {
    if (position && flyTrigger && flyTrigger > 0) {
      map.flyTo(position, 17, { animate: true, duration: 1.2 });
    }
  }, [flyTrigger, position, map]);

  return position ? <Marker position={position} /> : null;
};

const CATEGORY_NAME_OVERRIDES: Record<string, { name: string; description: string }> = {
  ROAD: {
    name: 'Infrastruktur Jalan',
    description: 'Jalan berlubang, retak, amblas, atau kerusakan permukaan jalan',
  },
  DRAINAGE: {
    name: 'Sistem Drainase',
    description: 'Saluran air tersumbat, banjir, genangan, atau drainase rusak',
  },
  PUBLIC_FACILITY: {
    name: 'Fasilitas Publik',
    description: 'Kerusakan taman kota, bangku umum, halte, atau tempat sampah',
  },
  STREET_LIGHTING: {
    name: 'Penerangan Jalan',
    description: 'Lampu jalan mati, berkedip, tiang miring, atau armatur rusak',
  },
  SIDEWALK: {
    name: 'Trotoar & Pejalan Kaki',
    description: 'Trotoar rusak, berlubang, atau akses pejalan kaki terhalang',
  },
  TRAFFIC: {
    name: 'Rambu & Lalu Lintas',
    description: 'Rambu jalan rusak, hilang, atau lampu lalu lintas padam',
  },
  OTHER: {
    name: 'Lainnya',
    description: 'Gangguan fasilitas dan infrastruktur perkotaan lainnya',
  },
};

const normalizeCategories = (rawCategories: Category[]): Category[] => {
  return rawCategories.map((cat) => {
    const code = cat.id?.toUpperCase();
    const override = CATEGORY_NAME_OVERRIDES[code];
    return {
      id: code || cat.id,
      name: override?.name || cat.name,
      description: cat.description || override?.description || 'Kategori gangguan infrastruktur perkotaan',
    };
  });
};

const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB for photos
const MAX_VIDEO_BYTES = 10 * 1024 * 1024; // 10 MB for MP4 videos
const COMPRESS_THRESHOLD_BYTES = 2 * 1024 * 1024; // 2 MB trigger for light compression
const MAX_IMAGE_DIMENSION = 1600; // 1600 px max width/height
const COMPRESS_QUALITY = 0.82;

/**
 * Extracts APP1 (EXIF/XMP) segments from an original JPEG ArrayBuffer and injects them
 * into a canvas-compressed JPEG ArrayBuffer so camera EXIF metadata is preserved.
 */
const preserveJpegExifSegments = (originalBuffer: ArrayBuffer, compressedBuffer: ArrayBuffer): ArrayBuffer => {
  try {
    const orig = new Uint8Array(originalBuffer);
    const comp = new Uint8Array(compressedBuffer);
    if (orig.length < 4 || comp.length < 4) return compressedBuffer;
    if (orig[0] !== 0xff || orig[1] !== 0xd8 || comp[0] !== 0xff || comp[1] !== 0xd8) {
      return compressedBuffer;
    }

    const app1Segments: Uint8Array[] = [];
    let offset = 2;
    while (offset + 4 <= orig.length) {
      if (orig[offset] !== 0xff) break;
      const marker = orig[offset + 1];
      // Stop at Start of Scan (SOS = 0xDA) or End of Image (EOI = 0xD9)
      if (marker === 0xda || marker === 0xd9) break;
      const segLength = (orig[offset + 2] << 8) | orig[offset + 3];
      if (segLength < 2 || offset + 2 + segLength > orig.length) break;

      if (marker === 0xe1) {
        app1Segments.push(orig.slice(offset, offset + 2 + segLength));
      }
      offset += 2 + segLength;
    }

    if (app1Segments.length === 0) return compressedBuffer;

    const totalApp1Bytes = app1Segments.reduce((acc, s) => acc + s.length, 0);
    const merged = new Uint8Array(comp.length + totalApp1Bytes);
    // Copy SOI (0xFF 0xD8)
    merged[0] = 0xff;
    merged[1] = 0xd8;
    let writePos = 2;
    for (const seg of app1Segments) {
      merged.set(seg, writePos);
      writePos += seg.length;
    }
    merged.set(comp.subarray(2), writePos);
    return merged.buffer;
  } catch {
    return compressedBuffer;
  }
};

/**
 * Compresses an oversized image (> 5 MB) in the browser using <canvas> only when explicitly
 * requested by the user. Images <= 5 MB are never touched by <canvas> so original EXIF and
 * C2PA/XMP provenance metadata remain 100% intact for backend verificationEngine scanning.
 */
const compressOversizedImage = async (file: File): Promise<File> => {
  if (!file.type.startsWith('image/') || file.size <= MAX_IMAGE_BYTES) return file;

  return new Promise<File>((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = async () => {
      URL.revokeObjectURL(objectUrl);
      try {
        const { naturalWidth: width, naturalHeight: height } = img;
        const needsResize = width > MAX_IMAGE_DIMENSION || height > MAX_IMAGE_DIMENSION;
        const needsSizeCompression = file.size > COMPRESS_THRESHOLD_BYTES;

        if (!needsResize && !needsSizeCompression) {
          return resolve(file);
        }

        let targetW = width;
        let targetH = height;
        if (needsResize) {
          const scale = Math.min(MAX_IMAGE_DIMENSION / width, MAX_IMAGE_DIMENSION / height);
          targetW = Math.max(1, Math.round(width * scale));
          targetH = Math.max(1, Math.round(height * scale));
        }

        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          return resolve(file);
        }

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, targetW, targetH);

        const outputMime = file.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
        const outputExt = outputMime === 'image/webp' ? '.webp' : '.jpg';

        canvas.toBlob(
          async (blob) => {
            if (!blob) {
              return resolve(file);
            }
            try {
              let finalBuffer = await blob.arrayBuffer();
              if (
                outputMime === 'image/jpeg' &&
                (file.type === 'image/jpeg' || file.type === 'image/jpg')
              ) {
                const origBuffer = await file.arrayBuffer();
                finalBuffer = preserveJpegExifSegments(origBuffer, finalBuffer);
              }

              // If compressed output is larger than original and original was already <= 5MB & not resized, keep original
              if (finalBuffer.byteLength >= file.size && file.size <= MAX_IMAGE_BYTES && !needsResize) {
                return resolve(file);
              }

              const baseName = file.name.replace(/\.[^/.]+$/, '');
              const compressedFile = new File([finalBuffer], `${baseName}${outputExt}`, {
                type: outputMime,
                lastModified: file.lastModified,
              });
              resolve(compressedFile);
            } catch {
              resolve(file);
            }
          },
          outputMime,
          COMPRESS_QUALITY
        );
      } catch {
        resolve(file);
      }
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };

    img.src = objectUrl;
  });
};

const renderCategoryIcon = (categoryId: string, isSelected: boolean) => {
  const iconClass = `w-6 h-6 transition-colors ${isSelected ? 'text-primary' : 'text-text-secondary'}`;
  switch (categoryId.toUpperCase()) {
    case 'ROAD':
      return <RouteIcon className={iconClass} />;
    case 'DRAINAGE':
      return <Droplets className={iconClass} />;
    case 'PUBLIC_FACILITY':
      return <Building2 className={iconClass} />;
    case 'STREET_LIGHTING':
      return <Lightbulb className={iconClass} />;
    case 'SIDEWALK':
      return <Footprints className={iconClass} />;
    case 'TRAFFIC':
      return <TrafficCone className={iconClass} />;
    default:
      return <HelpCircle className={iconClass} />;
  }
};

const Report: React.FC = () => {
  const {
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
  } = useReportForm();

  const [loading, setLoading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [uploadStage, setUploadStage] = useState<string>('');
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [trackingCode, setTrackingCode] = useState('');
  const [locatingGps, setLocatingGps] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [flyTrigger, setFlyTrigger] = useState(0);

  // Dynamic API + Fallback states for Categories & Subcategories
  const [categories, setCategories] = useState<Category[]>([]);
  const [categoriesLoading, setCategoriesLoading] = useState<boolean>(true);
  const [categoriesError, setCategoriesError] = useState<string | null>(null);

  const [subcategories, setSubcategories] = useState<Subcategory[]>(() =>
    selectedCategory ? FALLBACK_SUBCATEGORIES[selectedCategory] || [] : []
  );
  const [subcategoriesLoading, setSubcategoriesLoading] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();

  const loadCategoriesFromApi = useCallback(async (showSpinner = false) => {
    if (showSpinner) {
      setCategoriesLoading(true);
      setCategoriesError(null);
    }
    try {
      const res = await axios.get('http://localhost:3000/api/report-categories', {
        timeout: 4000,
      });
      const apiCategories: Category[] = Array.isArray(res.data?.categories) ? res.data.categories : [];
      if (apiCategories.length > 0) {
        setCategories(normalizeCategories(apiCategories));
        setCategoriesError(null);
      } else {
        setCategories(FALLBACK_CATEGORIES);
        setCategoriesError(
          'Daftar kategori dari server kosong. Menampilkan pilihan kategori standar agar laporan tetap dapat dibuat.'
        );
      }
    } catch {
      setCategories(FALLBACK_CATEGORIES);
      setCategoriesError(
        'Gagal memuat daftar kategori dari server. Menampilkan pilihan kategori standar agar Anda tetap dapat melanjutkan laporan.'
      );
    } finally {
      setCategoriesLoading(false);
    }
  }, []);

  useEffect(() => {
    let isMounted = true;
    axios
      .get('http://localhost:3000/api/report-categories', { timeout: 4000 })
      .then((res) => {
        if (!isMounted) return;
        const apiCategories: Category[] = Array.isArray(res.data?.categories) ? res.data.categories : [];
        if (apiCategories.length > 0) {
          setCategories(normalizeCategories(apiCategories));
          setCategoriesError(null);
        } else {
          setCategories(FALLBACK_CATEGORIES);
          setCategoriesError(
            'Daftar kategori dari server kosong. Menampilkan pilihan kategori standar agar laporan tetap dapat dibuat.'
          );
        }
      })
      .catch(() => {
        if (!isMounted) return;
        setCategories(FALLBACK_CATEGORIES);
        setCategoriesError(
          'Gagal memuat daftar kategori dari server. Menampilkan pilihan kategori standar agar Anda tetap dapat melanjutkan laporan.'
        );
      })
      .finally(() => {
        if (isMounted) {
          setCategoriesLoading(false);
        }
      });

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    if (!selectedCategory) {
      return;
    }

    let isMounted = true;

    axios
      .get(`http://localhost:3000/api/report-categories/${selectedCategory}/subcategories`, {
        timeout: 4000,
      })
      .then((res) => {
        if (!isMounted) return;
        const apiSubs: Subcategory[] = Array.isArray(res.data?.subcategories) ? res.data.subcategories : [];
        if (apiSubs.length > 0) {
          setSubcategories(apiSubs);
          setSelectedSubcategory((prev) => {
            if (prev && apiSubs.some((s) => s.id === prev)) {
              return prev;
            }
            return apiSubs[0].id;
          });
        }
      })
      .catch(() => {
        // Fallback subcategories are already active
      })
      .finally(() => {
        if (isMounted) {
          setSubcategoriesLoading(false);
        }
      });

    return () => {
      isMounted = false;
    };
  }, [selectedCategory, setSelectedSubcategory]);

  const handleSelectCategory = (categoryId: string) => {
    setSelectedCategory(categoryId);
    const defaultSubs = FALLBACK_SUBCATEGORIES[categoryId] || [
      { id: `${categoryId}_GENERAL`, name: 'Gangguan Umum' },
    ];
    setSubcategories(defaultSubs);
    setSelectedSubcategory(defaultSubs[0]?.id || `${categoryId}_GENERAL`);
    setSubcategoriesLoading(true);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      const allowedImageTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
      const allowedVideoTypes = ['video/mp4'];
      const rawFiles = Array.from(e.target.files);
      const validFiles: File[] = [];

      for (const f of rawFiles) {
        const isImage = allowedImageTypes.includes(f.type);
        const isVideo = allowedVideoTypes.includes(f.type);

        if (!isImage && !isVideo) {
          toast({
            title: 'Format File Tidak Didukung',
            message: `File "${f.name}" ditolak. Gunakan format JPG, PNG, WEBP (maks. 5 MB) atau MP4 (maks. 10 MB).`,
            variant: 'error',
          });
          continue;
        }

        if (isVideo && f.size > MAX_VIDEO_BYTES) {
          toast({
            title: 'Ukuran Video Terlalu Besar',
            message: `Video "${f.name}" (${(f.size / (1024 * 1024)).toFixed(1)} MB) melebihi batas maksimal 10 MB untuk format MP4.`,
            variant: 'error',
          });
          continue;
        }

        if (isImage) {
          // Jangan kompres foto yang ukurannya sudah <= 5 MB agar file asli beserta metadata EXIF / C2PA dikirim utuh ke backend
          if (f.size <= MAX_IMAGE_BYTES) {
            validFiles.push(f);
            continue;
          }

          // Hanya tawarkan kompresi atau tolak jika ukuran foto melebihi 5 MB
          const sizeMb = (f.size / (1024 * 1024)).toFixed(1);
          const wantCompress = window.confirm(
            `Foto "${f.name}" (${sizeMb} MB) melebihi batas maksimal 5 MB.\n\n` +
              `Apakah Anda ingin mengompresi foto ini di browser agar di bawah 5 MB?\n` +
              `(Peringatan: Kompresi browser dapat menghapus metadata kamera EXIF sehingga foto ditandai perlu verifikasi manual).`
          );

          if (!wantCompress) {
            toast({
              title: 'Ukuran Foto Terlalu Besar',
              message: `Foto "${f.name}" (${sizeMb} MB) ditolak karena melebihi batas maksimal 5 MB.`,
              variant: 'error',
            });
            continue;
          }

          const processedImage = await compressOversizedImage(f);
          if (processedImage.size > MAX_IMAGE_BYTES) {
            toast({
              title: 'Ukuran Foto Masih Terlalu Besar',
              message: `Foto "${f.name}" (${(processedImage.size / (1024 * 1024)).toFixed(1)} MB) masih melebihi batas maksimal 5 MB setelah kompresi.`,
              variant: 'error',
            });
            continue;
          }
          toast({
            title: 'Foto Dikompresi (> 5 MB)',
            message: `Foto "${f.name}" dikompresi menjadi ${(processedImage.size / (1024 * 1024)).toFixed(1)} MB. Catatan: Kompresi browser dapat menghapus metadata EXIF.`,
            variant: 'info' as any,
          });
          validFiles.push(processedImage);
        } else {
          validFiles.push(f);
        }
      }

      if (validFiles.length === 0) {
        e.target.value = '';
        return;
      }

      const selectedFiles = validFiles.slice(0, 3); // Max 3
      setFiles(selectedFiles);
      setSubmitError(null);

      const previews = selectedFiles.map((file) => URL.createObjectURL(file));
      setFilePreviews(previews);
    }
  };

  const removeFile = (index: number) => {
    const newFiles = [...files];
    newFiles.splice(index, 1);
    setFiles(newFiles);

    const newPreviews = [...filePreviews];
    URL.revokeObjectURL(newPreviews[index]);
    newPreviews.splice(index, 1);
    setFilePreviews(newPreviews);
  };

  const handleNext = () => {
    if (step === 1 && !selectedCategory) {
      toast({
        title: 'Kategori Belum Dipilih',
        message: 'Silakan pilih salah satu kategori gangguan sebelum melanjutkan.',
        variant: 'error',
      });
      return;
    }
    setStep((s) => s + 1);
  };

  const handlePrev = () => setStep((s) => Math.max(1, s - 1));

  const handleUseCurrentLocation = () => {
    setGpsError(null);
    if (!navigator.geolocation) {
      const msg = 'Peramban Anda tidak mendukung fitur geolokasi GPS.';
      setGpsError(msg);
      toast({ title: 'GPS Tidak Tersedia', message: msg, variant: 'error' });
      return;
    }

    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        const newLatLng = new L.LatLng(lat, lng);
        setPosition(newLatLng);
        setFlyTrigger((prev) => prev + 1);
        setLocatingGps(false);
        toast({
          title: 'Lokasi Ditemukan',
          message: `Titik koordinat diperbarui ke lokasi Anda (${lat.toFixed(5)}, ${lng.toFixed(5)}).`,
          variant: 'success',
        });
      },
      (err) => {
        setLocatingGps(false);
        let msg = 'Gagal mendapatkan lokasi GPS. Pastikan layanan lokasi perangkat Anda aktif.';
        if (err.code === err.PERMISSION_DENIED) {
          msg = 'Izin akses lokasi ditolak oleh browser. Silakan izinkan akses lokasi pada pengaturan situs di browser Anda atau pilih titik secara manual di peta.';
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          msg = 'Sinyal lokasi GPS tidak tersedia saat ini. Silakan pilih titik lokasi secara manual pada peta.';
        } else if (err.code === err.TIMEOUT) {
          msg = 'Waktu pencarian koordinat GPS habis. Silakan coba lagi atau klik titik lokasi pada peta.';
        }
        setGpsError(msg);
        toast({ title: 'Gagal Mengambil Lokasi', message: msg, variant: 'error' });
      },
      {
        enableHighAccuracy: true,
        timeout: 12000,
        maximumAge: 0,
      }
    );
  };

  const handleSubmit = async () => {
    const effectiveSubcategory =
      selectedSubcategory ||
      FALLBACK_SUBCATEGORIES[selectedCategory]?.[0]?.id ||
      'OTHER_INFRASTRUCTURE';

    if (!position || files.length === 0 || !description.trim() || !selectedCategory) {
      toast({ title: 'Gagal', message: 'Data laporan belum lengkap.', variant: 'error' });
      return;
    }

    setLoading(true);
    setSubmitError(null);
    setUploadProgress(5);
    setUploadStage('Menyiapkan & mengunggah file bukti visual ke server...');

    const formData = new FormData();
    formData.append('category', selectedCategory);
    formData.append('subcategory', effectiveSubcategory);
    formData.append('description', description);
    formData.append('latitude', position.lat.toString());
    formData.append('longitude', position.lng.toString());
    formData.append('address', address);

    files.forEach((file) => {
      formData.append('evidence', file);
    });

    try {
      const res = await axios.post('http://localhost:3000/api/reports', formData, {
        timeout: 45000,
        onUploadProgress: (progressEvent) => {
          if (progressEvent.total && progressEvent.total > 0) {
            const pct = Math.min(95, Math.max(10, Math.round((progressEvent.loaded * 100) / progressEvent.total)));
            setUploadProgress(pct);
            if (pct >= 90) {
              setUploadStage('Menyimpan laporan & menjadwalkan verifikasi AI worker...');
            } else {
              setUploadStage(`Mengunggah file bukti visual ke server (${pct}%)...`);
            }
          }
        },
      });
      setUploadProgress(100);
      setUploadStage('Laporan berhasil disimpan!');
      setTrackingCode(res.data.trackingCode);
      setStep(6); // Success step
    } catch (err: any) {
      const status = err?.response?.status;
      const serverMsg = err?.response?.data?.message;
      const serverDetails = err?.response?.data?.details;
      let errMsg = 'Terjadi kesalahan saat mengirim laporan. Silakan coba lagi.';

      if (err?.code === 'ECONNABORTED') {
        errMsg =
          'Waktu unggah laporan habis (timeout 45 detik). Server atau proses verifikasi sedang sibuk — silakan klik "Coba Kirim Ulang".';
      } else if (status === 413) {
        errMsg = serverMsg || 'Ukuran file melebihi batas maksimal (Foto maks. 5 MB, Video MP4 maks. 10 MB).';
      } else if (status === 400) {
        errMsg = serverMsg || 'Data laporan atau format file bukti tidak valid.';
      } else if (status === 429) {
        errMsg =
          serverMsg ||
          'Server sedang menerima terlalu banyak permintaan (429). Tunggu beberapa detik lalu coba kirim ulang.';
      } else if (status && status >= 500) {
        errMsg =
          serverMsg
            ? `${serverMsg}${serverDetails ? ` (${serverDetails})` : ''}`
            : 'Terjadi gangguan pada server backend saat menyimpan laporan. Silakan coba kirim ulang.';
      } else if (!err?.response) {
        errMsg =
          'Tidak dapat terhubung ke server ImarahAI (localhost:3000). Pastikan layanan backend aktif dan koneksi jaringan stabil.';
      }

      setSubmitError(errMsg);
      toast({
        title: 'Gagal Mengirim Laporan',
        message: errMsg,
        variant: 'error',
      });
    } finally {
      setLoading(false);
    }
  };

  const copyTrackingCode = () => {
    navigator.clipboard.writeText(trackingCode);
    toast({ title: 'Tersalin', message: 'Tracking code disalin ke clipboard.', variant: 'success' });
  };

  const activeCategoryObj =
    categories.find((c) => c.id === selectedCategory) ||
    FALLBACK_CATEGORIES.find((c) => c.id === selectedCategory);

  const activeSubcategoryObj =
    subcategories.find((s) => s.id === selectedSubcategory) ||
    FALLBACK_SUBCATEGORIES[selectedCategory]?.find((s) => s.id === selectedSubcategory);

  return (
    <div className="min-h-screen bg-background flex flex-col">
      {/* Header */}
      <header className="bg-surface border-b border-border py-3 px-6 sticky top-0 z-50">
        <div className="max-w-3xl mx-auto flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2">
            <div className="w-8 h-8 rounded bg-primary flex items-center justify-center">
              <ShieldCheck className="text-white w-5 h-5" />
            </div>
            <span className="font-semibold text-lg text-text-primary">ImarahAI</span>
          </Link>
          <Link to="/tracking">
            <Button variant="ghost" size="sm">
              Cek Laporan
            </Button>
          </Link>
        </div>
      </header>

      <main className="flex-1 w-full max-w-3xl mx-auto p-4 sm:p-6 py-8">
        {step < 6 && (
          <div className="mb-8">
            <h1 className="text-2xl font-bold text-text-primary mb-2">Laporkan Gangguan Infrastruktur</h1>
            <p className="text-text-secondary text-sm">
              Bantu pemerintah merespons masalah dengan memberikan data lapangan yang akurat.
            </p>

            {/* Progress Indicator */}
            <div className="flex items-center justify-between mt-6 max-w-sm" aria-label="Tahapan Pelaporan">
              {[1, 2, 3, 4, 5].map((s) => (
                <div key={s} className="flex items-center">
                  <div
                    className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-medium transition-colors ${
                      step >= s
                        ? 'bg-primary text-white'
                        : 'bg-surface-muted text-text-muted border border-border'
                    }`}
                  >
                    {step > s ? <CheckCircle2 className="w-4 h-4" /> : s}
                  </div>
                  {s < 5 && (
                    <div className={`w-10 h-1 mx-1 rounded-full ${step > s ? 'bg-primary' : 'bg-surface-muted'}`} />
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        <Card className="shadow-md">
          {/* STEP 1: Kategori */}
          {step === 1 && (
            <>
              <CardHeader>
                <CardTitle>Kategori Gangguan</CardTitle>
                <CardDescription>Apa yang ingin Anda laporkan?</CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                {/* Fallback / Error Notice if API failed */}
                {categoriesError && (
                  <Alert variant="warning" data-testid="category-fallback-alert">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                      <div>
                        <AlertTitle>Mode Daftar Kategori Standar</AlertTitle>
                        <AlertDescription>{categoriesError}</AlertDescription>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => loadCategoriesFromApi(true)}
                        className="shrink-0 bg-surface"
                      >
                        <RefreshCw className="w-3.5 h-3.5 mr-1.5" /> Muat Ulang
                      </Button>
                    </div>
                  </Alert>
                )}

                {/* Skeleton Loader State */}
                {categoriesLoading ? (
                  <div
                    role="status"
                    aria-busy="true"
                    aria-label="Memuat daftar kategori gangguan"
                    data-testid="category-skeleton"
                    className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3"
                  >
                    {[1, 2, 3, 4, 5, 6].map((item) => (
                      <div
                        key={item}
                        className="p-4 rounded-lg border border-border bg-surface animate-pulse flex flex-col gap-3 min-h-[120px]"
                      >
                        <div className="flex items-center justify-between">
                          <div className="w-10 h-10 rounded-lg bg-surface-muted" />
                          <div className="w-5 h-5 rounded-full bg-surface-muted" />
                        </div>
                        <div className="h-4 w-2/3 bg-surface-muted rounded" />
                        <div className="h-3 w-full bg-surface-muted rounded" />
                      </div>
                    ))}
                  </div>
                ) : (
                  /* Selectable Category Cards */
                  <div
                    role="radiogroup"
                    aria-label="Apa yang ingin Anda laporkan?"
                    className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3"
                  >
                    {categories.map((cat) => {
                      const isSelected = selectedCategory === cat.id;
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          role="radio"
                          aria-checked={isSelected}
                          data-state={isSelected ? 'checked' : 'unchecked'}
                          data-testid={`category-card-${cat.id}`}
                          onClick={() => handleSelectCategory(cat.id)}
                          className={`group relative flex flex-col items-start text-left p-4 rounded-lg transition-all min-h-[124px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                            isSelected
                              ? 'border-2 border-primary bg-info-bg/70 text-primary shadow-sm ring-2 ring-primary/20'
                              : 'border border-border bg-surface text-text-primary hover:border-primary/50 hover:bg-surface-muted'
                          }`}
                        >
                          <div className="w-full flex items-center justify-between mb-3">
                            <div
                              className={`w-10 h-10 rounded-lg flex items-center justify-center transition-colors ${
                                isSelected
                                  ? 'bg-primary/15 text-primary'
                                  : 'bg-surface-muted text-text-secondary group-hover:bg-primary/10 group-hover:text-primary'
                              }`}
                            >
                              {renderCategoryIcon(cat.id, isSelected)}
                            </div>
                            <span
                              aria-hidden="true"
                              className={`w-5 h-5 rounded-full flex items-center justify-center transition-colors ${
                                isSelected
                                  ? 'bg-primary text-white'
                                  : 'border-2 border-border bg-surface group-hover:border-primary/50'
                              }`}
                            >
                              {isSelected && <CheckCircle2 className="w-3.5 h-3.5" />}
                            </span>
                          </div>
                          <span
                            className={`text-sm font-semibold mb-1 ${
                              isSelected ? 'text-primary' : 'text-text-primary'
                            }`}
                          >
                            {cat.name}
                          </span>
                          <span className="text-xs text-text-secondary leading-relaxed line-clamp-2">
                            {cat.description}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Subcategory Selector */}
                {selectedCategory && !categoriesLoading && (
                  <div className="mt-6 pt-6 border-t border-border">
                    <Label className="mb-3 block text-sm font-semibold text-text-primary">
                      Jenis Masalah Spesifik
                    </Label>
                    {subcategoriesLoading && subcategories.length === 0 ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" role="status" aria-busy="true">
                        {[1, 2, 3, 4].map((idx) => (
                          <div
                            key={idx}
                            className="h-11 rounded-md border border-border bg-surface-muted animate-pulse"
                          />
                        ))}
                      </div>
                    ) : (
                      <div
                        role="radiogroup"
                        aria-label="Jenis Masalah Spesifik"
                        className="grid grid-cols-1 sm:grid-cols-2 gap-3"
                      >
                        {subcategories.map((sub) => {
                          const isSubSelected = selectedSubcategory === sub.id;
                          return (
                            <button
                              key={sub.id}
                              type="button"
                              role="radio"
                              aria-checked={isSubSelected}
                              data-state={isSubSelected ? 'checked' : 'unchecked'}
                              onClick={() => setSelectedSubcategory(sub.id)}
                              className={`flex items-center justify-between text-left px-4 py-3 min-h-[44px] rounded-md transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                                isSubSelected
                                  ? 'border-2 border-primary bg-primary text-white shadow-sm font-semibold'
                                  : 'border border-border bg-surface hover:border-primary/40 hover:bg-surface-muted text-text-primary font-medium'
                              }`}
                            >
                              <span className="text-sm">{sub.name}</span>
                              {isSubSelected && <CheckCircle2 className="w-4 h-4 shrink-0 ml-2" />}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </CardContent>
              <CardFooter className="justify-between items-center border-t border-border pt-4">
                <p className="text-xs text-text-secondary">
                  {selectedCategory
                    ? `Dipilih: ${activeCategoryObj?.name || selectedCategory}`
                    : 'Pilih salah satu kategori di atas untuk melanjutkan.'}
                </p>
                <Button
                  type="button"
                  onClick={handleNext}
                  disabled={!selectedCategory || categoriesLoading}
                  data-testid="step1-next-button"
                >
                  Selanjutnya <ArrowRight className="w-4 h-4 ml-2" />
                </Button>
              </CardFooter>
            </>
          )}

          {/* STEP 2: Informasi */}
          {step === 2 && (
            <>
              <CardHeader>
                <CardTitle>Informasi Tambahan</CardTitle>
                <CardDescription>Jelaskan secara detail apa yang terjadi.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {/* Persisted Category Summary Banner */}
                <div
                  data-testid="selected-category-summary"
                  className="flex items-center justify-between p-3 rounded-lg bg-surface-muted border border-border text-sm"
                >
                  <div>
                    <span className="text-text-secondary">Kategori dipilih: </span>
                    <span className="font-semibold text-text-primary">
                      {activeCategoryObj?.name || selectedCategory}
                    </span>
                    {activeSubcategoryObj && (
                      <span className="text-text-secondary"> ({activeSubcategoryObj.name})</span>
                    )}
                  </div>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setStep(1)}>
                    Ubah
                  </Button>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="report-description">Deskripsi Lengkap</Label>
                  <textarea
                    id="report-description"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    rows={4}
                    className="flex w-full rounded-md border border-border bg-surface px-3 py-2 text-sm placeholder:text-text-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-50"
                    placeholder="Contoh: Air menggenang setinggi lutut sejak hujan deras kemarin sore. Saluran air tampaknya tersumbat sampah."
                  />
                </div>
              </CardContent>
              <CardFooter className="justify-between">
                <Button type="button" variant="ghost" onClick={handlePrev}>
                  <ArrowLeft className="w-4 h-4 mr-2" /> Kembali
                </Button>
                <Button type="button" onClick={handleNext} disabled={!description.trim()}>
                  Selanjutnya <ArrowRight className="w-4 h-4 ml-2" />
                </Button>
              </CardFooter>
            </>
          )}

          {/* STEP 3: Evidence */}
          {step === 3 && (
            <>
              <CardHeader>
                <CardTitle>Bukti Visual</CardTitle>
                <CardDescription>Unggah foto atau video agar AI dapat menganalisis tingkat risiko.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      fileInputRef.current?.click();
                    }
                  }}
                  className="border-2 border-dashed border-border rounded-lg p-8 flex flex-col items-center justify-center text-center cursor-pointer hover:bg-surface-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Camera className="w-10 h-10 text-text-muted mb-4" />
                  <p className="font-medium text-text-primary mb-1">Klik untuk mengunggah foto atau video</p>
                  <p className="text-sm text-text-secondary">
                    Format JPG, PNG, WEBP (maks. 5 MB) atau MP4 (maks. 10 MB)
                  </p>
                  <p className="text-xs text-text-muted mt-1">
                    Maksimal 3 file &middot; Foto &le; 5 MB dikirim utuh tanpa kompresi untuk menjaga keaslian metadata EXIF
                  </p>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,video/mp4"
                    multiple
                    className="hidden"
                    onChange={handleFileChange}
                  />
                </div>

                {filePreviews.length > 0 && (
                  <div className="grid grid-cols-3 gap-4 mt-4">
                    {filePreviews.map((src, i) => (
                      <div
                        key={i}
                        className="relative aspect-square rounded-md overflow-hidden border border-border group"
                      >
                        <img src={src} alt={`Bukti foto ${i + 1}`} className="w-full h-full object-cover" />
                        <button
                          type="button"
                          aria-label={`Hapus foto ${i + 1}`}
                          onClick={() => removeFile(i)}
                          className="absolute top-1 right-1 bg-black/60 text-white p-1.5 rounded-full opacity-90 group-hover:opacity-100 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <Alert variant="info">
                  <AlertTitle>Privasi Terjamin</AlertTitle>
                  <AlertDescription>
                    Foto yang Anda kirim hanya digunakan untuk keperluan analisis infrastruktur dan operasional
                    pemerintah.
                  </AlertDescription>
                </Alert>
              </CardContent>
              <CardFooter className="justify-between">
                <Button type="button" variant="ghost" onClick={handlePrev}>
                  <ArrowLeft className="w-4 h-4 mr-2" /> Kembali
                </Button>
                <Button type="button" onClick={handleNext} disabled={files.length === 0}>
                  Selanjutnya <ArrowRight className="w-4 h-4 ml-2" />
                </Button>
              </CardFooter>
            </>
          )}

          {/* STEP 4: Lokasi */}
          {step === 4 && (
            <>
              <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <CardTitle>Lokasi Gangguan</CardTitle>
                  <CardDescription>Pilih titik lokasi masalah pada peta atau gunakan GPS perangkat Anda.</CardDescription>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleUseCurrentLocation}
                  disabled={locatingGps}
                  data-testid="use-current-location-btn"
                  className="shrink-0 bg-surface border-primary/40 text-primary hover:bg-primary/10"
                >
                  <LocateFixed className={`w-4 h-4 mr-1.5 ${locatingGps ? 'animate-spin' : ''}`} />
                  {locatingGps ? 'Mencari Koordinat GPS...' : 'Gunakan Lokasi Anda Saat Ini'}
                </Button>
              </CardHeader>
              <CardContent className="space-y-4">
                {gpsError && (
                  <Alert variant="warning">
                    <AlertTitle>Peringatan Akses Lokasi</AlertTitle>
                    <AlertDescription>{gpsError}</AlertDescription>
                  </Alert>
                )}

                <div className="h-[300px] rounded-md overflow-hidden border border-border relative z-0">
                  <MapContainer
                    center={position ? [position.lat, position.lng] : [-6.2088, 106.8456]}
                    zoom={position ? 17 : 12}
                    style={{ height: '100%', width: '100%' }}
                  >
                    <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
                    <LocationPicker position={position} setPosition={setPosition} flyTrigger={flyTrigger} />
                  </MapContainer>
                </div>

                {position && (
                  <Alert variant="success" className="py-2">
                    <div className="flex items-center gap-2">
                      <MapPin className="w-4 h-4" />
                      <span>
                        Lokasi dipilih: {position.lat.toFixed(5)}, {position.lng.toFixed(5)}
                      </span>
                    </div>
                  </Alert>
                )}

                <div className="space-y-2">
                  <Label htmlFor="report-address">Detail Alamat / Patokan (Opsional)</Label>
                  <Input
                    id="report-address"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Contoh: Depan warung soto, dekat tiang listrik merah"
                  />
                </div>
              </CardContent>
              <CardFooter className="justify-between">
                <Button type="button" variant="ghost" onClick={handlePrev}>
                  <ArrowLeft className="w-4 h-4 mr-2" /> Kembali
                </Button>
                <Button type="button" onClick={handleNext} disabled={!position}>
                  Tinjau Laporan <ArrowRight className="w-4 h-4 ml-2" />
                </Button>
              </CardFooter>
            </>
          )}

          {/* STEP 5: Review */}
          {step === 5 && (
            <>
              <CardHeader>
                <CardTitle>Periksa Laporan Anda</CardTitle>
                <CardDescription>Pastikan seluruh informasi sudah akurat sebelum dikirim.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                <div className="p-4 bg-surface-muted rounded-md border border-border space-y-4">
                  <div>
                    <h4 className="text-xs font-semibold text-text-muted uppercase mb-1">Kategori</h4>
                    <p className="text-sm text-text-primary">
                      {activeCategoryObj?.name || selectedCategory}
                      {activeSubcategoryObj ? `: ${activeSubcategoryObj.name}` : ''}
                    </p>
                  </div>
                  <div>
                    <h4 className="text-xs font-semibold text-text-muted uppercase mb-1">Deskripsi</h4>
                    <p className="text-sm text-text-primary">{description}</p>
                  </div>
                  <div>
                    <h4 className="text-xs font-semibold text-text-muted uppercase mb-1">Lokasi</h4>
                    <p className="text-sm text-text-primary">
                      {position?.lat.toFixed(5)}, {position?.lng.toFixed(5)}
                    </p>
                    {address && <p className="text-sm text-text-secondary mt-1">{address}</p>}
                  </div>
                  <div>
                    <h4 className="text-xs font-semibold text-text-muted uppercase mb-1">
                      Bukti Foto ({files.length})
                    </h4>
                    <div className="flex gap-2 mt-2">
                      {filePreviews.map((src, i) => (
                        <img
                          key={i}
                          src={src}
                          alt={`Bukti foto ${i + 1}`}
                          className="w-12 h-12 rounded object-cover border border-border"
                        />
                      ))}
                    </div>
                  </div>
                </div>

                {/* Upload Progress Indicator */}
                {loading && (
                  <div
                    role="status"
                    aria-live="polite"
                    data-testid="upload-progress-box"
                    className="p-4 rounded-lg border border-primary/30 bg-primary/5 space-y-2.5"
                  >
                    <div className="flex items-center justify-between text-xs font-semibold text-primary">
                      <span>{uploadStage || 'Mengunggah laporan...'}</span>
                      <span>{uploadProgress}%</span>
                    </div>
                    <div className="w-full h-2 bg-surface-muted rounded-full overflow-hidden border border-border">
                      <div
                        className="h-full bg-primary transition-all duration-300 rounded-full"
                        style={{ width: `${Math.max(5, Math.min(100, uploadProgress))}%` }}
                      />
                    </div>
                    <p className="text-[11px] text-text-secondary">
                      Mohon jangan tutup halaman ini hingga Tracking Code muncul. Analisis AI akan diproses otomatis setelah unggahan selesai.
                    </p>
                  </div>
                )}

                {/* Upload / Submission Error Banner */}
                {submitError && !loading && (
                  <Alert variant="danger" data-testid="report-submit-error">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                      <div>
                        <AlertTitle>Pengiriman Laporan Gagal</AlertTitle>
                        <AlertDescription>{submitError}</AlertDescription>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleSubmit}
                        className="shrink-0 bg-surface text-danger border-danger/30 hover:bg-danger/10"
                      >
                        <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
                        Coba Kirim Ulang
                      </Button>
                    </div>
                  </Alert>
                )}
              </CardContent>
              <CardFooter className="justify-between">
                <Button type="button" variant="ghost" onClick={handlePrev} disabled={loading}>
                  Edit Laporan
                </Button>
                <Button type="button" onClick={handleSubmit} isLoading={loading}>
                  {loading ? `Mengirim (${uploadProgress}%)...` : submitError ? 'Kirim Ulang Laporan' : 'Kirim Laporan'}
                </Button>
              </CardFooter>
            </>
          )}

          {/* STEP 6: Success */}
          {step === 6 && (
            <div className="text-center py-12 px-6">
              <div className="w-16 h-16 bg-success-bg rounded-full flex items-center justify-center mx-auto mb-6">
                <CheckCircle2 className="w-8 h-8 text-success" />
              </div>
              <h2 className="text-2xl font-bold text-text-primary mb-2">Laporan Berhasil Dikirim</h2>
              <p className="text-text-secondary mb-8 max-w-sm mx-auto">
                Laporan Anda akan dianalisis oleh AI dan ditindaklanjuti oleh petugas berwenang.
              </p>

              <div className="bg-surface-muted border border-border rounded-lg p-6 max-w-sm mx-auto mb-8">
                <p className="text-xs text-text-muted uppercase font-semibold mb-2">Tracking Code</p>
                <div className="text-2xl font-bold font-mono text-text-primary mb-4 tracking-wider">
                  {trackingCode}
                </div>
                <p className="text-sm text-text-secondary mb-4">
                  Simpan kode ini untuk memantau status laporan Anda.
                </p>
                <Button type="button" variant="outline" className="w-full" onClick={copyTrackingCode}>
                  Salin Tracking Code
                </Button>
              </div>

              <div className="flex flex-col sm:flex-row gap-4 justify-center">
                <Link to="/" onClick={resetForm}>
                  <Button type="button" variant="ghost">
                    Kembali ke Beranda
                  </Button>
                </Link>
                <Link to={`/tracking?code=${trackingCode}`} onClick={resetForm}>
                  <Button type="button">Cek Status Sekarang</Button>
                </Link>
              </div>
            </div>
          )}
        </Card>
      </main>
    </div>
  );
};

export default Report;
