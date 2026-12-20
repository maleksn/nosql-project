"""Local multilingual sentence embeddings. No user queries leave Docker."""
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

# Split text into small parts called tokens. Use at most 128 per text.
tok = Tokenizer.from_file("tokenizer.json")
tok.enable_truncation(max_length=128)
tok.enable_padding()
options = ort.SessionOptions()
options.intra_op_num_threads = 2
model = ort.InferenceSession("model.onnx", options, providers=["CPUExecutionProvider"])

# 1. Turn each text into numbers the model can read.
# 2. Run the model and ignore the extra space after short texts.
# 3. Return one vector of the same length for each text.
def embed(texts):
    items = tok.encode_batch(texts)
    fields = {"input_ids":"ids","attention_mask":"attention_mask","token_type_ids":"type_ids"}
    inputs = {p.name: np.array([getattr(t, fields[p.name]) for t in items], dtype=np.int64)
              for p in model.get_inputs()}
    hidden = model.run(None, inputs)[0]
    # The mask marks real tokens so extra space does not change the average.
    mask = inputs["attention_mask"][:, :, None]
    vectors = (hidden * mask).sum(1) / mask.sum(1)
    # Scale each vector to length one before sending it back.
    return (vectors / np.linalg.norm(vectors, axis=1, keepdims=True)).tolist()

class Handler(BaseHTTPRequestHandler):
    # 1. Read the JSON list from the app.
    # 2. Run the model and send the vectors back as JSON.
    def do_POST(self):
        data = self.rfile.read(int(self.headers['Content-Length']))
        result = json.dumps(embed(json.loads(data))).encode()
        self.send_response(200)
        self.send_header("Content-Type","application/json")
        self.end_headers()
        self.wfile.write(result)

HTTPServer(("0.0.0.0", 8090), Handler).serve_forever()
