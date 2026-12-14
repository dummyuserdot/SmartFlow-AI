import { GoogleGenAI, Type } from '@google/genai';

export interface VisionDetectionResult {
  vehicles: Array<{
    vehicleClass: 'car' | 'motorcycle' | 'bus' | 'truck' | 'bicycle';
    confidence: number;
    laneHint: string;
    bbox: { x: number; y: number; width: number; height: number };
  }>;
  summary: {
    totalDetected: number;
    estimatedDensity: 'Low Traffic' | 'Medium Traffic' | 'High Traffic' | 'Critical Congestion';
    sceneNotes: string;
  };
}

export async function analyzeTrafficFrameWithGemini(
  base64Image: string,
  mimeType: string
): Promise<VisionDetectionResult> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured in Settings > Secrets.');
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const cleanBase64 = base64Image.includes(',') ? base64Image.split(',')[1] : base64Image;

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: mimeType || 'image/jpeg',
            data: cleanBase64,
          },
        },
        {
          text:
            'Inspect this traffic camera frame. Detect visible road vehicles (car, motorcycle, bus, truck, bicycle). ' +
            'Return normalized bounding boxes [0..1] for x, y, width, height, estimated confidence [0.5..0.99], ' +
            'laneHint (lane-1, lane-2, lane-3, or lane-4), and an objective scene congestion summary.',
        },
      ],
    },
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          vehicles: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                vehicleClass: { type: Type.STRING },
                confidence: { type: Type.NUMBER },
                laneHint: { type: Type.STRING },
                bbox: {
                  type: Type.OBJECT,
                  properties: {
                    x: { type: Type.NUMBER },
                    y: { type: Type.NUMBER },
                    width: { type: Type.NUMBER },
                    height: { type: Type.NUMBER },
                  },
                },
              },
            },
          },
          summary: {
            type: Type.OBJECT,
            properties: {
              totalDetected: { type: Type.INTEGER },
              estimatedDensity: { type: Type.STRING },
              sceneNotes: { type: Type.STRING },
            },
          },
        },
      },
    },
  });

  const text = (response.text ?? '{}').trim();
  const parsed = JSON.parse(text) as VisionDetectionResult;
  return parsed;
}
