"""Local multilingual sentence embeddings. No user queries leave Docker."""
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

tok = Tokenizer.from_file("tokenizer.json")
tok.enable_truncation(max_length=128)
tok.enable_padding()
options = ort.SessionOptions()
options.intra_op_num_threads = 2
model = ort.InferenceSession("model.onnx", options, providers=["CPUExecutionProvider"])

def embed(texts):
    items = tok.encode_batch(texts)
    fields = {"input_ids":"ids","attention_mask":"attention_mask","token_type_ids":"type_ids"}
    inputs = {p.name: np.array([getattr(t, fields[p.name]) for t in items], dtype=np.int64)
              for p in model.get_inputs()}
    hidden = model.run(None, inputs)[0]
    mask = inputs["attention_mask"][:, :, None]
    vectors = (hidden * mask).sum(1) / mask.sum(1)
    return (vectors / np.linalg.norm(vectors, axis=1, keepdims=True)).tolist()

class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        data = self.rfile.read(int(self.headers['Content-Length']))
        result = json.dumps(embed(json.loads(data))).encode()
        self.send_response(200)
        self.send_header("Content-Type","application/json")
        self.end_headers()
        self.wfile.write(result)

HTTPServer(("0.0.0.0", 8090), Handler).serve_forever()
