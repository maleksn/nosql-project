FROM python:3.11-slim
WORKDIR /model
RUN pip install --no-cache-dir numpy==1.26.4 onnxruntime==1.20.1 tokenizers==0.21.2
ARG MODEL=https://huggingface.co/Xenova/paraphrase-multilingual-MiniLM-L12-v2/resolve/2c4055b12046f11709e9df2c122e59ffbdc2f900
RUN python -c "import urllib.request as u; u.urlretrieve('$MODEL/tokenizer.json','tokenizer.json'); u.urlretrieve('$MODEL/onnx/model_quantized.onnx','model.onnx')"
COPY encode.py .
USER nobody
CMD ["python","encode.py"]
