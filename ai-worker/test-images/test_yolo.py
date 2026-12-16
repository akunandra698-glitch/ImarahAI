from ultralytics import YOLO
import sys

model_path, image_path, output_path = sys.argv[1:4]

model = YOLO(model_path)
print("Model berhasil dimuat.")
print("Kelas model:", model.names)

results = model.predict(
    source=image_path,
    device="cpu",
    imgsz=320,
    conf=0.25,
    save=True,
    project=output_path,
    name="road-test-output",
    exist_ok=True,
    verbose=True
)

count = sum(len(result.boxes) for result in results)
print("\nJumlah objek terdeteksi:", count)

for result in results:
    for box in result.boxes:
        class_id = int(box.cls[0])
        confidence = float(box.conf[0])
        print(f"Kelas: {model.names[class_id]} | Confidence: {confidence:.3f}")

print("\nSelesai. Periksa gambar hasil prediksi di folder road-test-output.")
