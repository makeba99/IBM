from EmotionDetection import emotion_detector

result = emotion_detector("I am glad this happened")

assert result["dominant_emotion"] == "joy"

print("All tests passed")
