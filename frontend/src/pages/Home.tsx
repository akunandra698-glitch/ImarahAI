import React from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheck, Cpu, ArrowRight, CheckCircle2, Info, Navigation, Search } from 'lucide-react';
import { Button } from '../components/ui/Button';
import { Card, CardContent } from '../components/ui/Card';

const Home: React.FC = () => {
  return (
    <div className="min-h-screen bg-background text-text-primary flex flex-col font-sans">
      {/* Header with glassmorphism */}
      <header className="sticky top-0 z-50 glass">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-primary to-accent flex items-center justify-center shadow-md">
              <ShieldCheck className="text-white w-5 h-5" />
            </div>
            <span className="font-bold text-xl tracking-tight text-primary">ImarahAI</span>
          </div>
          <nav className="flex items-center gap-6">
            <Link to="/tracking" className="text-sm font-semibold text-text-secondary hover:text-primary transition-colors flex items-center gap-1">
              <Search className="w-4 h-4" /> Cek Laporan
            </Link>
            <Link to="/login">
              <Button variant="primary" size="sm" className="shadow-sm hover:shadow-md transition-shadow">
                Portal Petugas
              </Button>
            </Link>
          </nav>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero Section with dot pattern & soft gradient */}
        <section className="relative pt-24 pb-32 md:pt-40 md:pb-48 px-6 overflow-hidden bg-dot-pattern">
          {/* Subtle background glow */}
          <div className="absolute top-[-10%] left-1/2 -translate-x-1/2 w-[800px] h-[500px] bg-accent/10 rounded-full blur-3xl pointer-events-none"></div>
          
          <div className="max-w-7xl mx-auto flex flex-col items-center text-center relative z-10">
            <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-surface border border-border text-primary text-sm font-semibold mb-8 shadow-sm animate-in fade-in slide-in-from-bottom-4 duration-500">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-primary"></span>
              </span>
              Sistem Tata Kelola infrastruktur Nasional
            </div>
            
            <h1 className="text-4xl md:text-6xl lg:text-7xl font-extrabold tracking-tight text-text-primary max-w-4xl mb-6 animate-in fade-in slide-in-from-bottom-4 duration-500 delay-100 leading-[1.1]">
              Pantau & Prioritaskan <br/>
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-primary to-accent">Infrastruktur Perkotaan</span>
            </h1>
            
            <p className="text-lg md:text-xl text-text-secondary max-w-2xl mb-10 animate-in fade-in slide-in-from-bottom-4 duration-500 delay-200 font-medium">
              Laporkan gangguan drainase secara presisi. AI Imarah membantu pemerintah menganalisis dan merespons masalah dengan data terukur.
            </p>
            
            <div className="flex flex-col sm:flex-row gap-4 animate-in fade-in slide-in-from-bottom-4 duration-500 delay-300">
              <Link to="/report">
                <Button size="lg" className="w-full sm:w-auto gap-2 shadow-lg hover:shadow-xl transition-all transform hover:-translate-y-0.5">
                  Buat Laporan Baru <ArrowRight className="w-5 h-5" />
                </Button>
              </Link>
              <Link to="/tracking">
                <Button variant="outline" size="lg" className="w-full sm:w-auto bg-surface hover:bg-surface-muted transition-colors">
                  Lacak Status Laporan
                </Button>
              </Link>
            </div>
          </div>
        </section>

        {/* How It Works Section */}
        <section className="py-24 bg-surface px-6 border-y border-border relative">
          <div className="max-w-7xl mx-auto relative z-10">
            <div className="text-center mb-16">
              <h2 className="text-3xl font-bold mb-4 text-text-primary">Mekanisme Kerja Terintegrasi</h2>
              <p className="text-text-secondary max-w-2xl mx-auto text-lg">Alur penanganan otomatis dari pelaporan warga hingga eksekusi instansi terkait.</p>
            </div>
            
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
              {[
                { step: '01', title: 'Akuisisi Data', desc: 'Warga mengunggah koordinat dan bukti visual kendala drainase.' },
                { step: '02', title: 'Analisis Spasial AI', desc: 'Sistem mendeteksi tingkat keparahan berdasarkan elevasi dan visualisasi genangan.' },
                { step: '03', title: 'Kalkulasi Risiko', desc: 'Penentuan indeks ancaman terhadap infrastruktur dan aktivitas publik.' },
                { step: '04', title: 'Prioritas Otomatis', desc: 'Penyusunan antrean penanganan secara presisi berdasarkan urgensi.' },
                { step: '05', title: 'Smart Routing', desc: 'Disposisi otomatis ke dashboard instansi (SDA, PU, Bina Marga) yang paling relevan.' },
                { step: '06', title: 'Tindak Lanjut', desc: 'Petugas memverifikasi data dan menerjunkan armada operasional ke lapangan.' }
              ].map((item, i) => (
                <Card key={i} className="bg-surface border border-border shadow-sm hover:shadow-md hover:border-primary/30 transition-all duration-300 transform hover:-translate-y-1 group">
                  <CardContent className="p-8">
                    <div className="text-4xl font-extrabold text-surface-muted group-hover:text-primary/10 transition-colors mb-4">{item.step}</div>
                    <h3 className="text-xl font-bold mb-3 text-text-primary group-hover:text-primary transition-colors">{item.title}</h3>
                    <p className="text-text-secondary leading-relaxed">{item.desc}</p>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        </section>

        {/* AI Explanation Section */}
        <section className="py-28 px-6 bg-surface-muted/50">
          <div className="max-w-7xl mx-auto flex flex-col lg:flex-row gap-16 items-center">
            <div className="flex-1 space-y-6">
              <div className="w-14 h-14 bg-gradient-to-br from-primary to-accent text-white rounded-2xl flex items-center justify-center shadow-lg">
                <Cpu className="w-7 h-7" />
              </div>
              <h2 className="text-3xl md:text-4xl font-bold text-text-primary leading-tight">
                Keputusan Berbasis Data & AI
              </h2>
              <p className="text-lg text-text-secondary leading-relaxed">
                ImarahAI tidak menggantikan petugas. Sistem ini mempercepat birokrasi dengan menganalisis secara real-time data visual dan spasial untuk menghasilkan rekomendasi teknis dan rute tugas.
              </p>
              
              <div className="flex items-start gap-4 p-5 bg-surface border border-border rounded-xl shadow-sm mt-8">
                <div className="bg-info-bg p-2 rounded-lg text-info shrink-0">
                  <Info className="w-6 h-6" />
                </div>
                <div>
                  <h4 className="font-bold text-text-primary mb-1">Human-in-the-Loop</h4>
                  <p className="text-sm text-text-secondary">AI memberikan parameter risiko (High/Medium/Low). Namun validasi akhir dan operasional tetap dilakukan oleh otoritas Pemerintah Daerah.</p>
                </div>
              </div>
            </div>
            
            <div className="flex-1 w-full relative">
              <div className="aspect-square md:aspect-[4/3] rounded-3xl bg-surface border border-border shadow-xl flex flex-col items-center justify-center overflow-hidden p-8 relative group">
                {/* Background Decor */}
                <div className="absolute inset-0 bg-dot-pattern opacity-50"></div>
                <div className="absolute top-0 right-0 w-64 h-64 bg-accent/5 rounded-full blur-3xl -translate-y-1/2 translate-x-1/2"></div>
                
                <Card className="w-full max-w-md shadow-2xl z-10 border-t-4 border-t-primary transform transition-transform group-hover:scale-105 duration-500">
                  <CardContent className="p-6">
                    <div className="flex items-center justify-between mb-6 pb-4 border-b border-border">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-success-bg flex items-center justify-center">
                          <CheckCircle2 className="w-6 h-6 text-success" />
                        </div>
                        <div>
                          <div className="font-bold text-text-primary">Analisis AI Selesai</div>
                          <div className="text-xs font-medium text-text-muted mt-0.5">Laporan #MJ-2026-9821</div>
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-2xl font-black text-success">89%</div>
                        <div className="text-[10px] font-bold text-text-muted uppercase">Confidence</div>
                      </div>
                    </div>
                    
                    <div className="space-y-4">
                      <div>
                        <div className="flex justify-between text-xs font-bold text-text-secondary uppercase mb-1.5">
                          <span>Prediksi Genangan</span>
                          <span className="text-text-primary">45 cm</span>
                        </div>
                        <div className="h-2 bg-surface-muted rounded-full overflow-hidden">
                          <div className="h-full bg-warning w-[65%] rounded-full"></div>
                        </div>
                      </div>
                      
                      <div className="grid grid-cols-2 gap-3 pt-2">
                        <div className="bg-surface-muted rounded-lg p-3 border border-border">
                          <div className="text-[10px] font-bold text-text-muted uppercase mb-1">Kategori</div>
                          <div className="font-semibold text-text-primary text-sm">Sumbatan Padat</div>
                        </div>
                        <div className="bg-danger-bg rounded-lg p-3 border border-danger/20">
                          <div className="text-[10px] font-bold text-danger uppercase mb-1">Risiko</div>
                          <div className="font-bold text-danger text-sm">CRITICAL</div>
                        </div>
                      </div>
                      
                      <div className="pt-2">
                         <div className="flex items-center gap-2 text-xs font-semibold text-primary bg-primary/10 p-2.5 rounded-lg border border-primary/20">
                           <Navigation className="w-4 h-4" /> Routing: Dinas Pekerjaan Umum
                         </div>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-border bg-surface py-12 px-6 mt-auto relative z-10">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row justify-between items-center gap-6">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-surface-muted border border-border flex items-center justify-center">
              <ShieldCheck className="text-primary w-4 h-4" />
            </div>
            <span className="font-bold text-text-primary">ImarahAI</span>
          </div>
          <div className="text-sm font-medium text-text-secondary">
            &copy; {new Date().getFullYear()} Hak Cipta Dilindungi. Sistem Tata Kelola Pemerintah.
          </div>
        </div>
      </footer>
    </div>
  );
};

export default Home;
