import os
import sys
import uuid
import cv2
import numpy as np
from ultralytics import YOLO

def compute_iou(boxA, boxB):
    xA = max(boxA[0], boxB[0])
    yA = max(boxA[1], boxB[1])
    xB = min(boxA[2], boxB[2])
    yB = min(boxA[3], boxB[3])
    interArea = max(0, xB - xA) * max(0, yB - yA)
    boxAArea = (boxA[2] - boxA[0]) * (boxA[3] - boxA[1])
    boxBArea = (boxB[2] - boxB[0]) * (boxB[3] - boxB[1])
    iou = interArea / float(boxAArea + boxBArea - interArea + 1e-6)
    return iou

def evaluate_preds(gt_boxes, pred_boxes, iou_thresh=0.5):
    # Match predictions to GT. Returns TP, FP, FN lists
    # Each box is (cls, x1, y1, x2, y2, [conf])
    matched_gt = set()
    matched_pred = set()
    tps = []
    fps = []
    fns = []

    # Sort preds by conf descending (greedy match)
    pred_boxes = sorted(pred_boxes, key=lambda x: x[5], reverse=True)

    for i, p in enumerate(pred_boxes):
        best_iou = 0
        best_gt_idx = -1
        for j, g in enumerate(gt_boxes):
            if j in matched_gt: continue
            if int(p[0]) != int(g[0]): continue # Class must match
            iou = compute_iou(p[1:5], g[1:5])
            if iou > best_iou:
                best_iou = iou
                best_gt_idx = j
        if best_iou >= iou_thresh:
            matched_gt.add(best_gt_idx)
            matched_pred.add(i)
            tps.append({'pred': p, 'gt': gt_boxes[best_gt_idx], 'iou': best_iou})
        else:
            fps.append({'pred': p})
            
    for j, g in enumerate(gt_boxes):
        if j not in matched_gt:
            fns.append({'gt': g})
            
    return tps, fps, fns

def main():
    print("--- ImarahAI V1 Academic Visualization Demo ---")
    base_dir = os.path.dirname(os.path.abspath(__file__))
    results_dir = os.path.join(base_dir, 'results')
    os.makedirs(results_dir, exist_ok=True)
    
    # Paths (adjust to your structure)
    worker_dir = os.path.abspath(os.path.join(base_dir, '..', '..'))
    model_path = os.path.join(worker_dir, 'runs', 'detect', 'runs', 'infrastructure', 'v1-cpu-poc backup', 'weights', 'best.pt')
    if not os.path.exists(model_path):
        model_path = os.path.join(worker_dir, 'runs', 'infrastructure', 'v1-cpu-poc backup', 'weights', 'best.pt')
        
    dataset_base = os.path.join(worker_dir, 'datasets', 'infrastructure', 'A Curated RGB Dataset for Real-Time Road Damage De', 'A Curated RGB Dataset for Real-Time Road Damage De', 'Road Damage Annotated Data', 'Data Y12 Final')
    img_dir = os.path.join(dataset_base, 'valid', 'images')
    lbl_dir = os.path.join(dataset_base, 'valid', 'labels')

    if not os.path.exists(model_path):
        sys.exit(f"❌ ERROR: Model not found at {model_path}")
    if not os.path.exists(img_dir) or not os.path.exists(lbl_dir):
        sys.exit("❌ ERROR: Dataset valid/images or valid/labels not found.")

    print(f"✅ Loading model: {model_path}")
    model = YOLO(model_path)
    class_names = {0: 'Crack', 1: 'Pothole', 2: 'Surface Erosion'}
    
    # Selecting 3 images objectively covering all 3 classes
    # Assuming these exist in validation set based on prior analysis
    test_files = [
        "Pothole_108_jpg.rf.81aa363acbb08c1ddc04716bc58359b1.jpg",
        "Surface_114_jpg.rf.61ec9024e7780d2ba1d3dcd62bd69160.jpg",
        "crack_124_jpg.rf.27316e9cb32311b5e0d1a7ec81c6b166.jpg"
    ]
    
    for filename in test_files:
        img_path = os.path.join(img_dir, filename)
        lbl_path = os.path.join(lbl_dir, filename.replace('.jpg', '.txt'))
        
        if not os.path.exists(img_path):
            print(f"⚠️ Warning: Image {filename} not found. Skipping.")
            continue
            
        img = cv2.imread(img_path)
        if img is None: continue
        H, W = img.shape[:2]
        
        # Read GT
        gt_boxes = []
        if os.path.exists(lbl_path):
            with open(lbl_path, 'r') as f:
                for line in f:
                    parts = line.strip().split()
                    if len(parts) >= 5:
                        cls_id = int(parts[0])
                        x_c, y_c, w, h = map(float, parts[1:5])
                        x1 = max(0, int((x_c - w/2) * W))
                        y1 = max(0, int((y_c - h/2) * H))
                        x2 = min(W-1, int((x_c + w/2) * W))
                        y2 = min(H-1, int((y_c + h/2) * H))
                        gt_boxes.append((cls_id, x1, y1, x2, y2))
                        
        print(f"\n==========================================")
        print(f"🖼️ Image: {filename}")
        print(f"GT Objects: {len(gt_boxes)}")
        
        # Inference 0.25
        res_25 = model(img_path, conf=0.25, imgsz=320, verbose=False)[0]
        pred_25 = []
        for box in res_25.boxes:
            c = float(box.conf[0])
            cls_id = int(box.cls[0])
            coords = box.xyxy[0].tolist()
            pred_25.append((cls_id, coords[0], coords[1], coords[2], coords[3], c))
            
        # Inference 0.10
        res_10 = model(img_path, conf=0.10, imgsz=320, verbose=False)[0]
        pred_10 = []
        for box in res_10.boxes:
            c = float(box.conf[0])
            cls_id = int(box.cls[0])
            coords = box.xyxy[0].tolist()
            pred_10.append((cls_id, coords[0], coords[1], coords[2], coords[3], c))
            
        # Eval 0.25
        tp25, fp25, fn25 = evaluate_preds(gt_boxes, pred_25)
        # Eval 0.10
        tp10, fp10, fn10 = evaluate_preds(gt_boxes, pred_10)
        
        print(f"\n[Conf 0.25] Detections: {len(pred_25)} | TP: {len(tp25)}, FP: {len(fp25)}, FN: {len(fn25)}")
        if len(pred_25) == 0:
            print("  -> Status: NO_DETECTION")
        for tp in tp25: print(f"  [TP] {class_names.get(tp['pred'][0])} (Conf: {tp['pred'][5]:.2f}, IoU: {tp['iou']: .2f})")
        for fp in fp25: print(f"  [FP] {class_names.get(fp['pred'][0])} (Conf: {fp['pred'][5]:.2f})")
        for fn in fn25: print(f"  [FN] {class_names.get(fn['gt'][0])} (Missed)")
        
        print(f"\n[Conf 0.10] Detections: {len(pred_10)} | TP: {len(tp10)}, FP: {len(fp10)}, FN: {len(fn10)}")
        if len(pred_10) == 0:
            print("  -> Status: NO_DETECTION")
        for tp in tp10: print(f"  [TP] {class_names.get(tp['pred'][0])} (Conf: {tp['pred'][5]:.2f}, IoU: {tp['iou']: .2f})")
        for fp in fp10: print(f"  [FP] {class_names.get(fp['pred'][0])} (Conf: {fp['pred'][5]:.2f})")
        for fn in fn10: print(f"  [FN] {class_names.get(fn['gt'][0])} (Missed)")
        
        # Drawing
        img_gt = img.copy()
        cv2.putText(img_gt, "GROUND TRUTH", (10, 30), cv2.FONT_HERSHEY_SIMPLEX, 0.8, (0,255,0), 2)
        for g in gt_boxes:
            cv2.rectangle(img_gt, (int(g[1]), int(g[2])), (int(g[3]), int(g[4])), (0,255,0), 2)
            cv2.putText(img_gt, f"GT:{class_names.get(g[0])}", (int(g[1]), max(20, int(g[2])-10)), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0,255,0), 2)
            
        img_25 = img.copy()
        cv2.putText(img_25, "PREDICTION: CONF 0.25 (PRODUCTION)", (10, 30), cv2.FONT_HERSHEY_SIMPLEX, 0.8, (255,0,0), 2)
        if len(pred_25) == 0:
            cv2.putText(img_25, "NO_DETECTION", (50, H//2), cv2.FONT_HERSHEY_SIMPLEX, 1.5, (0,0,255), 3)
        for p in pred_25:
            cv2.rectangle(img_25, (int(p[1]), int(p[2])), (int(p[3]), int(p[4])), (255,0,0), 2)
            cv2.putText(img_25, f"{class_names.get(p[0])} {p[5]:.2f}", (int(p[1]), max(20, int(p[2])-10)), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (255,0,0), 2)
            
        img_10 = img.copy()
        cv2.putText(img_10, "PREDICTION: CONF 0.10", (10, 30), cv2.FONT_HERSHEY_SIMPLEX, 0.8, (0,165,255), 2)
        cv2.putText(img_10, "WARNING: FOR ACADEMIC ANALYSIS ONLY", (10, 60), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0,0,255), 2)
        if len(pred_10) == 0:
            cv2.putText(img_10, "NO_DETECTION", (50, H//2), cv2.FONT_HERSHEY_SIMPLEX, 1.5, (0,0,255), 3)
        for p in pred_10:
            cv2.rectangle(img_10, (int(p[1]), int(p[2])), (int(p[3]), int(p[4])), (0,165,255), 2)
            cv2.putText(img_10, f"{class_names.get(p[0])} {p[5]:.2f}", (int(p[1]), max(20, int(p[2])-10)), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0,165,255), 2)
            
        # Combine images horizontally
        combined = np.hstack((img_gt, img_25, img_10))
        
        # Save
        out_name = f"{filename.split('.')[0]}_{uuid.uuid4().hex[:6]}.jpg"
        out_path = os.path.join(results_dir, out_name)
        cv2.imwrite(out_path, combined)
        print(f"✅ Saved visualization to: {out_path}")

if __name__ == "__main__":
    main()
